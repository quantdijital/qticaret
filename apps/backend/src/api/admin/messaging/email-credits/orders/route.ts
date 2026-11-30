import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestEmailCreditOrderWorkflow } from "../../../../../workflows/messaging/email-credit-order"
import { AUDIT_RESOURCE_ID, AUDIT_RESULT } from "../../../../http/audit/notes"
import type { AdminPostAiCreditOrderType } from "../../../ai/validators"

/**
 * POST /admin/messaging/email-credits/orders (docs/27 M2): "Ek paket al",
 * a request for one of the platform's e-mail packs; staff mark it paid.
 * The body is `{ pack_id }` alone (the pack's credits and price are the
 * platform's). The owner's alone (`permission-rules.ts`); the audit entry
 * names the pack and the request, as the AI credits' does.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostAiCreditOrderType>,
  res: MedusaResponse
): Promise<void> {
  const { result } = await requestEmailCreditOrderWorkflow(req.scope).run({
    input: { pack_id: req.validatedBody.pack_id, user_id: req.auth_context.actor_id },
  })
  res.locals[AUDIT_RESOURCE_ID] = result.id
  res.locals[AUDIT_RESULT] = { pack_id: result.pack.id }
  res.status(201).json({ order: result })
}
