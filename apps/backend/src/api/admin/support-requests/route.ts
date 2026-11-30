import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { supportListView } from "../../../lib/support-desk/shop"
import { openSupportRequestWorkflow } from "../../../workflows/support-desk"
import { AUDIT_RESOURCE_ID, AUDIT_RESULT } from "../../http/audit/notes"
import type { AdminPostSupportRequestType } from "./validators"

/**
 * GET /admin/support-requests (the owner's; adr/0061 Ek "Destek
 * talepleri"): the shop's requests to the platform, read from the control
 * plane now. `connection` says when there is none (`unmanaged`: not
 * connected to the platform) or it could not be read (`unavailable`).
 */
export async function GET(_req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json(await supportListView())
}

/**
 * POST /admin/support-requests: "Yeni talep", opened on the control plane
 * under the signed-in owner's name. Recorded without its words.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostSupportRequestType>,
  res: MedusaResponse
): Promise<void> {
  const { result } = await openSupportRequestWorkflow(req.scope).run({
    input: { ...req.validatedBody, user_id: req.auth_context.actor_id },
  })
  res.locals[AUDIT_RESOURCE_ID] = result.id
  res.locals[AUDIT_RESULT] = { category: result.category, number: result.number }
  res.status(201).json({ request: result })
}
