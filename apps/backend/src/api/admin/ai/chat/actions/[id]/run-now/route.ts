import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerClick } from "../../view"

/**
 * POST /admin/ai/chat/actions/:id/run-now (adr/0093 Ek "Planlı
 * eylemler"): "Şimdi uygula" on one's own planned card, before its time.
 * Runs the stored payload as a confirm would, with the role asked again
 * and the drift check; its planned return stays. 409 `ai.action_not_open`
 * when it is no longer planned (it ran, or was cancelled), `ai.action_stale`;
 * 403 `ai.action_forbidden`.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await answerClick(req, res, "run")
}
