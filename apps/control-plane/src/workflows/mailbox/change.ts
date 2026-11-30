import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { MailboxAction, MailboxRefusal } from "@qticaret/types/control-plane"
import { mailboxSetup } from "../../lib/mailbox/env"
import { planMailbox } from "../../lib/mailbox/manage"
import { readMailboxMx } from "../../lib/mailbox/mx"
import { clearLeftoverMailboxes } from "../../lib/mailbox/leftovers"
import { loadMailboxes } from "../../lib/mailbox/store"
import { mailboxIn } from "../modules"
import { undoableStep } from "../undoable"
import { providerStep } from "./provider-step"
import type { Prepared, Reserved } from "./provider-step"

/**
 * One change to a shop's mailboxes (docs/27 M7), from its panel through
 * `POST /tenant-api/v1/email/mailboxes`: plan (`manage.ts`; the MX read
 * fresh when turning on or checking) → reserve our row (a domain, a
 * mailbox's place under the lock, a request) → the provider's call →
 * settle our rows. A provider call that fails throws: the reserved row
 * is taken back (a make that may have left its mailbox deletes it there
 * first; one the provider keeps leaves the row `orphan`, review O1), and a later failure takes the provider's change back
 * too (compensation: the domain or the mailbox removed again). A
 * password's change and a mailbox's removal cannot be undone at the
 * provider: they are the last outside call of their run.
 *
 * The password arrives sealed (`secret.ts`) and is opened only inside the
 * provider's step, never kept, never logged.
 */

export interface MailboxChangeInput {
  tenant_id: string
  /** The change; a password in it is always null here (it travels sealed). */
  action: MailboxAction
  sealed_password: string | null
}

export interface MailboxChangeResult {
  refusal: MailboxRefusal | null
}

const CLEARS_LEFTOVERS = new Set<MailboxAction["action"]>(["create", "check", "disable"])

const planStep = createStep("cp-mailbox-plan", async (input: MailboxChangeInput, { container }) => {
  const setup = mailboxSetup()
  if (!setup) {
    return new StepResponse<Prepared>({
      tenantId: input.tenant_id,
      plan: { kind: "refused", reason: "unavailable" },
      mx: null,
    })
  }
  // Review O1: a dead or failed make's mailbox deleted at the provider before its place is freed
  if (CLEARS_LEFTOVERS.has(input.action.action)) {
    await clearLeftoverMailboxes(container, setup.provider, input.tenant_id).catch(() => undefined)
  }
  const loaded = await loadMailboxes(container, input.tenant_id)
  const domain = loaded.state.enabled?.domain ?? loaded.state.domain
  const readsMx = input.action.action === "enable" || input.action.action === "check"
  const mx = readsMx && domain ? await readMailboxMx(domain, setup.provider.mxHosts()) : null
  return new StepResponse<Prepared>({
    tenantId: input.tenant_id,
    plan: planMailbox(loaded.state, input.action, { mx }),
    mx,
  })
})

const RESERVE_REFUSAL = {
  limit: "limit_reached",
  taken: "taken",
  // Review D3: mailboxes turned off meanwhile
  not_enabled: "not_enabled",
} as const satisfies Record<string, MailboxRefusal>

type ReserveUndo = { kind: "none" } | { kind: "domain" | "account" | "order"; id: string }

const reserveStep = undoableStep(
  "cp-mailbox-reserve",
  async (prepared: Prepared, container): Promise<{ output: Reserved; undo: ReserveUndo }> => {
    const mailboxes = mailboxIn(container)
    const setup = mailboxSetup()
    const plan = prepared.plan
    const none: Reserved = { refusal: null, accountId: null, domainRowId: null }
    const now = new Date()
    if (plan.kind === "refused") {
      return { output: { ...none, refusal: plan.reason }, undo: { kind: "none" } }
    }
    if (plan.kind === "enable" && setup) {
      const row = await mailboxes.createMailboxDomains({
        tenant_id: prepared.tenantId,
        domain: plan.domain,
        provider: setup.provider.kind,
        mx_state: prepared.mx ?? "unknown",
        mx_checked_at: now,
      })
      return {
        output: { ...none, domainRowId: row.id },
        undo: { kind: "domain", id: row.id },
      }
    }
    if (plan.kind === "create" && setup) {
      const reservation = await mailboxes.reserveMailbox({
        tenantId: prepared.tenantId,
        domainId: plan.domainId,
        domain: plan.domain,
        localPart: plan.localPart,
        allowance: plan.allowance,
        quotaMb: setup.quotaMb,
        sendsPerHour: setup.sendsPerHour,
        now,
      })
      if (reservation.kind !== "reserved") {
        const reason: MailboxRefusal = RESERVE_REFUSAL[reservation.kind]
        return { output: { ...none, refusal: reason }, undo: { kind: "none" } }
      }
      return {
        output: { ...none, accountId: reservation.id },
        undo: { kind: "account", id: reservation.id },
      }
    }
    if (plan.kind === "order" && setup) {
      const order = await mailboxes.requestOrder({
        tenantId: prepared.tenantId,
        count: plan.count,
        unitPrice: setup.extraPrice,
        requestedBy: plan.requestedBy,
        now,
      })
      return order
        ? { output: none, undo: { kind: "order", id: order.id } }
        : { output: { ...none, refusal: "order_pending" }, undo: { kind: "none" } }
    }
    return { output: none, undo: { kind: "none" } }
  },
  async (undo: ReserveUndo, container) => {
    const mailboxes = mailboxIn(container)
    if (undo.kind === "domain") {
      await mailboxes.deleteMailboxDomains(undo.id)
    } else if (undo.kind === "account") {
      // Review O1: an orphan's mailbox the provider would not delete keeps its row
      const [row] = await mailboxes.listMailboxAccounts({ id: undo.id }, { select: ["status"] })
      if (row?.status !== "orphan") {
        await mailboxes.deleteMailboxAccounts(undo.id)
      }
    } else if (undo.kind === "order") {
      await mailboxes.deleteMailboxOrders(undo.id)
    }
  }
)

const settleStep = createStep(
  "cp-mailbox-settle",
  async (input: { prepared: Prepared; reserved: Reserved }, { container }) => {
    const mailboxes = mailboxIn(container)
    const { plan, mx } = input.prepared
    if (input.reserved.refusal) {
      return new StepResponse<MailboxChangeResult>({ refusal: input.reserved.refusal })
    }
    switch (plan.kind) {
      case "refused":
        return new StepResponse<MailboxChangeResult>({ refusal: plan.reason })
      case "check":
        await mailboxes.updateMailboxDomains({
          id: plan.domainId,
          mx_state: mx ?? "unknown",
          mx_checked_at: new Date(),
        })
        break
      case "create":
        if (input.reserved.accountId) {
          await mailboxes.updateMailboxAccounts({ id: input.reserved.accountId, status: "active" })
        }
        break
      case "delete":
        await mailboxes.deleteMailboxAccounts(plan.accountId)
        break
      case "disable":
        await mailboxes.deleteMailboxDomains(plan.domainId)
        break
      // Kept when reserved (a domain, a request), changed at the provider, or nothing
      case "enable":
      case "order":
      case "reset_password":
      case "nothing":
        break
    }
    return new StepResponse<MailboxChangeResult>({ refusal: null })
  }
)

export const mailboxChangeWorkflow = createWorkflow(
  { name: "cp-mailbox-change", store: false },
  (input: WorkflowData<MailboxChangeInput>) => {
    const prepared = planStep(input)
    const reserved = reserveStep(prepared)
    providerStep({ prepared, reserved, sealed: input.sealed_password })
    const result = settleStep({ prepared, reserved })
    return new WorkflowResponse(result)
  }
)
