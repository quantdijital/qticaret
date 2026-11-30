import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { reissuePlanDocuments } from "../../../../lib/fleet/reissue"
import { syncMailboxesSoon } from "../../../../lib/mailbox/tenant-sync"
import { provisioner } from "../../../../lib/provisioning/provider"
import { ProvisioningError } from "../../../../lib/provisioning/provisioner"
import {
  CLOSE_STARTS,
  confirmsSlug,
  purgeProblem,
  removalProblem,
  reopenProblem,
} from "../../../../lib/tenants/closure"
import { closureEvidence, purgeRetryAllowed } from "../../../../lib/tenants/closure-evidence"
import type { ManualStatusMove } from "../../../../lib/tenants/status-moves"
import type { TenantRecord } from "../../../../modules/tenants/types"
import { STALE_AFTER_MS } from "../../../../modules/provisioning/types"
import { fleetIn, provisioningIn, tenantsIn } from "../../../../workflows/modules"
import { moveTenantStatusWorkflow } from "../../../../workflows/tenants/tenant-status"
import { contextOf } from "../../../../workflows/provisioning/target"
import { noteAuditChanges } from "../../../http/audit"
import { actorOf, tenantParam } from "./params"
import { startFromRequest } from "./provisioning"

/**
 * F16.11, the routes' part: the typed slug, whether the shop may, the
 * status move with its reason; then the run (provisioning.ts). Refusals
 * are answered here with their code (Medusa's own CONFLICT answer would
 * replace it): 400 `cp.confirm_mismatch`, 409 the rule's code, 503 when
 * this control plane has no provisioner (nothing is moved then).
 */

const conflict = (res: MedusaResponse, code: string) => {
  res.status(409).json({ type: "conflict", message: code })
}

/** The slug typed again, else 400; true when it matched. */
function confirmed(res: MedusaResponse, tenant: TenantRecord, typed: string): boolean {
  if (confirmsSlug(tenant.slug, typed)) {
    return true
  }
  res.status(400).json({ type: "invalid_data", message: "cp.confirm_mismatch" })
  return false
}

/** A provisioner here, else 503: checked before anything moves. */
function provisionerHere(res: MedusaResponse): boolean {
  try {
    provisioner()
    return true
  } catch (error) {
    if (error instanceof ProvisioningError && error.code === "cp.provisioner_unavailable") {
      res.status(503).json({ type: "unavailable", message: error.code })
      return false
    }
    throw error
  }
}

/**
 * Another run of the shop under way (a deletion, a backup), else false: a
 * status move is never made beside it (a reopening must not land while a
 * deletion runs). The run's own unique index still decides the race.
 */
async function busy(req: AuthenticatedMedusaRequest, res: MedusaResponse, tenantId: string) {
  const [latest] = await provisioningIn(req.scope).runsOf(tenantId, 1)
  const live =
    latest?.status === "running" &&
    Date.now() - new Date(latest.heartbeat_at).getTime() < STALE_AFTER_MS
  if (live) {
    conflict(res, "cp.provisioning_busy")
  }
  return live
}

/** The move with its reason, its audit from/to, the shop told at once; false when refused (409). */
async function moved(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  tenant: TenantRecord,
  move: ManualStatusMove,
  reason: string
): Promise<boolean> {
  let result: { from: string; to: string }
  try {
    ;({ result } = await moveTenantStatusWorkflow(req.scope).run({
      input: { tenant_id: tenant.id, move, actor: actorOf(req), note: reason },
    }))
  } catch (error) {
    const code = (error as { message?: unknown } | null)?.message
    if (code === "cp.status_transition" || code === "cp.reopen_needs_restore") {
      conflict(res, code)
      return false
    }
    throw error
  }
  noteAuditChanges(req, { status: { from: result.from, to: result.to } })
  // docs/27 M7 review O2: the shop's mailboxes stopped or let work again
  syncMailboxesSoon(req.scope, tenant.id)
  return true
}

/**
 * "Mağazayı kapat": `closing` (its storefront closes as a suspended one's,
 * once its document arrives), then the run: final backup, stop, `closed`.
 * A shop left `closing` by a failed run is run again without a new move.
 */
export async function closeFromRequest(
  req: AuthenticatedMedusaRequest<{ confirm: string; reason: string }>,
  res: MedusaResponse
): Promise<void> {
  const tenant = await tenantParam(req)
  if (!confirmed(res, tenant, req.validatedBody.confirm)) {
    return
  }
  if (!CLOSE_STARTS.includes(tenant.status)) {
    conflict(res, "cp.status_transition")
    return
  }
  if (!provisionerHere(res)) {
    return
  }
  if (await busy(req, res, tenant.id)) {
    return
  }
  if (tenant.status !== "closing") {
    if (!(await moved(req, res, tenant, "close", req.validatedBody.reason))) {
      return
    }
    await reissuePlanDocuments(req.scope, [tenant.id])
  }
  await startFromRequest(req, res, "close")
}

/** "Kurulumu kaldır": a setup that never went live nor reported an order, removed whole. */
export async function removeFromRequest(
  req: AuthenticatedMedusaRequest<{ confirm: string }>,
  res: MedusaResponse
): Promise<void> {
  const tenant = await tenantParam(req)
  if (!confirmed(res, tenant, req.validatedBody.confirm)) {
    return
  }
  const problem = removalProblem(tenant, await closureEvidence(req.scope, tenant.id))
  if (problem) {
    conflict(res, problem)
    return
  }
  if (provisionerHere(res)) {
    await startFromRequest(req, res, "remove")
  }
}

/** "Kalıcı sil": a closed shop past its retention window, its data deleted for good. */
export async function purgeFromRequest(
  req: AuthenticatedMedusaRequest<{ confirm: string }>,
  res: MedusaResponse
): Promise<void> {
  const tenant = await tenantParam(req)
  if (!confirmed(res, tenant, req.validatedBody.confirm)) {
    return
  }
  let problem = purgeProblem(tenant, new Date())
  // A deletion that stopped half way (review H1: marked at its start) may run again
  if (problem === "cp.tenant_purged" && (await purgeRetryAllowed(req.scope, tenant.id))) {
    problem = null
  }
  if (problem) {
    conflict(res, problem)
    return
  }
  if (provisionerHere(res)) {
    await startFromRequest(req, res, "purge")
  }
}

/**
 * "Yeniden aç": a closed shop whose data is still here moved back by its
 * payments (`active` or `restricted`), its closing's dates cleared, then
 * started. Its database gone (deleted, or never found): 409
 * `cp.reopen_needs_restore`, the runbook restores the final backup.
 */
export async function reopenFromRequest(
  req: AuthenticatedMedusaRequest<{ reason: string }>,
  res: MedusaResponse
): Promise<void> {
  const tenant = await tenantParam(req)
  const problem = reopenProblem(tenant)
  if (problem) {
    conflict(res, problem)
    return
  }
  if (!provisionerHere(res)) {
    return
  }
  let here = false
  try {
    const { target } = await contextOf(req.scope, tenant.id)
    here = (await provisioner().probe(target)).secrets
  } catch (error) {
    if (!(error instanceof ProvisioningError)) {
      throw error
    }
  }
  if (!here) {
    conflict(res, "cp.reopen_needs_restore")
    return
  }
  if (await busy(req, res, tenant.id)) {
    return
  }
  if (!(await moved(req, res, tenant, "reopen", req.validatedBody.reason))) {
    return
  }
  // Review I1: the keys its closing retired, back (the shop signs with the same key)
  if (tenant.closed_at) {
    await fleetIn(req.scope).restoreKeysAfterClosing(tenant.id, tenant.closed_at)
  }
  await tenantsIn(req.scope).updateTenants({ id: tenant.id, closed_at: null, retain_until: null })
  await reissuePlanDocuments(req.scope, [tenant.id])
  await startFromRequest(req, res, "start")
}
