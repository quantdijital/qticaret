import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { aiCreditOrderRequestSchema } from "@qticaret/types/control-plane"
import { requestEmailTopUp } from "../../../../../lib/email-credits/credits"
import { answeringAiConflicts } from "../../../../http/ai-conflicts"
import { tenantCallerOf } from "../../../../http/tenant-api"

/**
 * POST /tenant-api/v1/email/orders (a shop, signed; docs/27 M2): a top-up
 * request for one of the e-mail packs offered, the AI one's body and
 * answers (`{ pack_id, requested_by }`, strict; the pack's credits and
 * price are the platform's). Staff mark it paid on the same requests
 * screen; its credits go to the e-mail wallet.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = tenantCallerOf(req)
  res.setHeader("Cache-Control", "no-store")
  if (!caller) {
    res.status(401).json({ type: "unauthorized", message: "signature.invalid" })
    return
  }
  const body = aiCreditOrderRequestSchema.safeParse(req.body)
  if (!body.success) {
    res.status(400).json({ type: "invalid_data", message: "errors.invalid_request" })
    return
  }
  const order = await answeringAiConflicts(res, () =>
    requestEmailTopUp(req.scope, {
      tenantId: caller.tenantId,
      packId: body.data.pack_id,
      requestedBy: body.data.requested_by,
      now: new Date(),
    })
  )
  if (order === undefined) {
    return
  }
  res.status(201).json({ order })
}
