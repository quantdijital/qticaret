import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerClick } from "../../view"

/**
 * POST /admin/ai/chat/actions/:id/undo (adr/0093 Ek 2026-12-04): "Geri al"
 * within its time, through the same workflows; a record changed since
 * stays as it is. 409 `ai.action_undo_unavailable` when it cannot.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await answerClick(req, res, "undo")
}
