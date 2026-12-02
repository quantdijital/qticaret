import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { CP_AUDIT_MODULE } from "../../../../../../modules/cp-audit"
import type CpAuditModuleService from "../../../../../../modules/cp-audit/service"
import { supportDeskIn } from "../../../../../../workflows/modules"
import { tenantParam } from "../../params"
import { staffNames } from "../../views"

// The audit row a support grant leaves (route-table.ts), the only record of one
const GRANT_ACTION = "POST /admin/cp/tenants/:id/support-grants"

const minutesOf = (changes: Record<string, unknown> | null): number | null => {
  const grant = changes?.["support_grant"]
  const minutes =
    typeof grant === "object" && grant !== null && "minutes" in grant ? grant.minutes : null
  return typeof minutes === "number" && Number.isFinite(minutes) ? minutes : null
}

/**
 * GET /admin/cp/tenants/:id/summary (all staff; stage two of the panel's
 * redesign): what the shop's page opens with that no other read of it
 * answers: its open support requests in counts (as the menu's, for this
 * shop; the list's read is recorded, these counts are not), and the last
 * support access into its panel (when, by whom, until when), which its
 * activity already shows every role. No subject, no message, no reason.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const tenant = await tenantParam(req)
  const [support, [grant]] = await Promise.all([
    supportDeskIn(req.scope).staffSummary(tenant.id),
    req.scope
      .resolve<CpAuditModuleService>(CP_AUDIT_MODULE)
      .listCpAuditEntries(
        {
          resource_type: "tenant",
          resource_id: tenant.id,
          action: GRANT_ACTION,
          outcome: { $lt: 400 },
        },
        {
          select: ["id", "actor_id", "changes", "created_at"],
          order: { created_at: "DESC" },
          take: 1,
        }
      ),
  ])
  const names = grant ? await staffNames(req, [grant.actor_id]) : {}
  const minutes = grant ? minutesOf(grant.changes) : null
  const at = grant ? new Date(grant.created_at) : null
  res.setHeader("Cache-Control", "no-store")
  res.json({
    support: {
      ...support,
      oldest_waiting_at: support.oldest_waiting_at
        ? new Date(support.oldest_waiting_at).toISOString()
        : null,
    },
    support_access:
      grant && at
        ? {
            at: at.toISOString(),
            by: grant.actor_id ? (names[grant.actor_id] ?? null) : null,
            minutes,
            expires_at:
              minutes === null ? null : new Date(at.getTime() + minutes * 60_000).toISOString(),
          }
        : null,
  })
}
