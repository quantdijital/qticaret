import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { checkSenderDomain, relayEndpoint } from "../../../../../workflows/messaging/sender-domain"
import { senderDomainView } from "../route"

/**
 * POST /admin/messaging/sender-domain/check: "Doğrula": Resend looks at the
 * DNS again; through the relay (docs/27 M1) the control plane is read now.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  if (relayEndpoint()) {
    res.json(await senderDomainView(req.scope, { fresh: true }))
    return
  }
  await checkSenderDomain(req.scope)
  res.json(await senderDomainView(req.scope))
}
