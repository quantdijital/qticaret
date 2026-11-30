import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { sendingDomainOf } from "../../../../../../lib/email-relay/dns-records"
import { emailSenderView } from "../../../../../../lib/email-relay/view"
import { provisionEmailSenderWorkflow } from "../../../../../../workflows/email/provision-sender"
import { noteAuditChanges } from "../../../../../http/audit"
import { tenantParam } from "../../params"
import type { PostEmailSenderType } from "../../validators"

/**
 * GET /admin/cp/tenants/:id/email-sender (all staff): the shop's SES
 * sender, its status and DNS records (docs/27 M1).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const tenant = await tenantParam(req)
  res.json(await emailSenderView(req.scope, tenant.id))
}

/**
 * POST /admin/cp/tenants/:id/email-sender (owner, operator): the shop's
 * sender set up at SES (tenant, Easy DKIM identity, MAIL FROM, the two
 * configuration sets); answers the DNS records the shop adds. One per shop.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostEmailSenderType>,
  res: MedusaResponse
): Promise<void> {
  const tenant = await tenantParam(req)
  const domain = sendingDomainOf(req.validatedBody.domain)
  if (!domain) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.email_sender_domain_invalid")
  }
  await provisionEmailSenderWorkflow(req.scope).run({
    input: { tenant_id: tenant.id, domain },
  })
  noteAuditChanges(req, { email_sender: { to: domain } })
  res.json(await emailSenderView(req.scope, tenant.id))
}
