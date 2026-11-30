import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { emailWarmupView } from "../../../../../../lib/email-relay/warmup-view"
import { emailSendingIn } from "../../../../../../workflows/modules"
import { noteAuditChanges } from "../../../../../http/audit"
import { tenantParam } from "../../params"
import type { PostEmailWarmupType } from "../../validators"

/**
 * GET /admin/cp/tenants/:id/email-warmup (all staff): the shop's marketing
 * warm-up (docs/27 M1): its day, today's limit, a reputation hold, the
 * staff's own limit.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const tenant = await tenantParam(req)
  res.json(await emailWarmupView(req.scope, tenant.id))
}

/**
 * POST /admin/cp/tenants/:id/email-warmup (owner, operator; audited): the
 * staff's own marketing day limit for the shop, `null` back to the ramp. A
 * large number ends the warm-up; the day's cap still holds; 0 stops the
 * shop's marketing (the answer's `marketing_paused`). Transactional
 * e-mail is never limited by it.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostEmailWarmupType>,
  res: MedusaResponse
): Promise<void> {
  const tenant = await tenantParam(req)
  const sending = emailSendingIn(req.scope)
  const [sender] = await sending.listEmailSenders({ tenant_id: tenant.id }, { take: 1 })
  if (!sender) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "cp.email_sender_missing")
  }
  const limit = req.validatedBody.limit
  await sending.updateEmailSenders({ id: sender.id, warmup_override: limit })
  noteAuditChanges(req, { email_warmup_override: { from: sender.warmup_override, to: limit } })
  res.json(await emailWarmupView(req.scope, tenant.id))
}
