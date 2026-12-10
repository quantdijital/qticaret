import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerClick } from "../../view"

/**
 * POST /admin/ai/chat/actions/:id/cancel-revert (adr/0093 Ek "Planlı
 * eylemler"): the planned return of a done action taken off; the change
 * stays, and "Geri al" comes back for what is left of its 15 minutes
 * from the run. One's own; an owner or admin may take off anyone's from
 * the list. 409 `ai.action_not_open` when no return is planned any more.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await answerClick(req, res, "cancel_revert")
}
