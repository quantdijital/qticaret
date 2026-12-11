import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { EdgeError } from "../../lib/domains/cloudflare"
import { omit } from "../../lib/omit"
import { edgeClient } from "../../lib/domains/edge-env"
import { removeEdge, syncEdge } from "../../lib/domains/edge"
import type { EdgeColumns, EdgeRemoval } from "../../lib/domains/edge"
import type { CheckOutcome } from "../../lib/domains/verification"
import type { DomainRecord } from "../../modules/tenants/types"
import { tenantsIn } from "../modules"
import { undoableStep } from "../undoable"
import type { DomainCheckResult } from "./domain-check"

type Container = Parameters<typeof tenantsIn>[0]

/** Cloudflare's API did not take the change; the route answers 503 with it. */
export const EDGE_UNAVAILABLE = "cp.edge_unavailable"

/** What the step changes on the row: the check's outcome and the custom hostname. */
type Kept = Pick<
  DomainRecord,
  | "verification"
  | "verification_error"
  | "verified_at"
  | "txt_lost_since"
  | "last_checked_at"
  | "next_check_at"
  | "check_attempts"
  | keyof EdgeColumns
>

const keep = (row: DomainRecord): Kept => ({
  verification: row.verification,
  verification_error: row.verification_error,
  verified_at: row.verified_at,
  txt_lost_since: row.txt_lost_since,
  last_checked_at: row.last_checked_at,
  next_check_at: row.next_check_at,
  check_attempts: row.check_attempts,
  edge_hostname_id: row.edge_hostname_id,
  edge_status: row.edge_status,
  edge_ssl_status: row.edge_ssl_status,
  edge_records: row.edge_records,
})

function warn(container: Container, event: string, fields: Record<string, unknown>) {
  container.resolve(ContainerRegistrationKeys.LOGGER).warn(`${event} ${JSON.stringify(fields)}`)
}

export interface EdgeStepInput extends DomainCheckResult {
  tenant_id: string
  manual: boolean
}

/**
 * The checked domain's custom hostname on Cloudflare for SaaS (adr/0061
 * Ek 2026-12-11), after its DNS check: made, read or removed, and the
 * domain's state judged again (`active` only once Cloudflare says so).
 * Off (no `CP_CLOUDFLARE_*`): the DNS check's result stands. Undo: a
 * hostname made here is removed, the row put back.
 */
export const domainEdgeStep = undoableStep(
  "cp-tenant-domain-edge",
  async (input: EdgeStepInput, container) => {
    const { manual, ...rest } = input
    const result: DomainCheckResult = omit(rest, "tenant_id")
    const client = edgeClient()
    if (!client) {
      return { output: result, undo: null }
    }
    const service = tenantsIn(container)
    const row = (await service.domainsOf(input.tenant_id)).find((each) => each.id === input.id)
    if (!row) {
      return { output: result, undo: null }
    }
    const before = keep(row)
    const outcome: CheckOutcome = {
      ...before,
      last_checked_at: row.last_checked_at ?? new Date(),
    }
    let sync
    try {
      // The row as it was before this check (the DNS step has already written its outcome):
      // an API down keeps only a domain that was active, and a domain proved until now
      // is looked up on Cloudflare when no hostname id is kept
      sync = await syncEdge(client, { ...row, verification: input.from }, outcome, { manual })
    } catch (error) {
      // Only a domain taken back whose hostname Cloudflare would not remove: it stays proved
      if (!(error instanceof EdgeError)) {
        throw error
      }
      warn(container, "cp.domain_edge_remove_failed", {
        domain_id: row.id,
        err: error.code,
        cf: error.cloudflareCode,
      })
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, EDGE_UNAVAILABLE)
    }
    if (sync.error) {
      warn(container, "cp.domain_edge_failed", {
        domain_id: row.id,
        err: sync.error.code,
        cf: sync.error.cloudflareCode,
      })
    }
    const columns: EdgeColumns = sync.columns
    await service.updateTenantDomains({ id: row.id, ...sync.outcome, ...columns })
    const output: DomainCheckResult = {
      ...result,
      to: sync.outcome.verification,
      error: sync.outcome.verification_error,
    }
    return { output, undo: { id: row.id, before, created: sync.created } }
  },
  async (back: { id: string; before: Kept; created: string | null } | null, container) => {
    if (!back) {
      return
    }
    if (back.created) {
      // Never the token: the code only; a hostname left is looked up by name on the next check
      await edgeClient()
        ?.remove(back.created)
        .catch((error: unknown) => {
          warn(container, "cp.domain_edge_undo_failed", {
            domain_id: back.id,
            err: error instanceof EdgeError ? error.code : "unknown",
            cf: error instanceof EdgeError ? error.cloudflareCode : null,
          })
        })
    }
    await tenantsIn(container).updateTenantDomains({ id: back.id, ...back.before })
  }
)

/**
 * A removed custom domain's custom hostname removed too (the last step of
 * the removal: it failing puts the domain back, so no hostname is left
 * proxying a name the shop no longer holds). Off, or none: nothing.
 */
export const removeEdgeStep = createStep(
  "cp-tenant-remove-domain-edge",
  async (input: EdgeRemoval, { container }) => {
    const client = edgeClient()
    if (client) {
      try {
        await removeEdge(client, input)
      } catch (error) {
        warn(container, "cp.domain_edge_remove_failed", {
          err: error instanceof EdgeError ? error.code : "unknown",
          cf: error instanceof EdgeError ? error.cloudflareCode : null,
        })
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, EDGE_UNAVAILABLE)
      }
    }
    return new StepResponse(undefined)
  }
)
