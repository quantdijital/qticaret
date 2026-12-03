import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerClick } from "../../view"

/** POST /admin/ai/chat/actions/:id/cancel (adr/0093 Ek 2026-12-04): "Vazgeç" on one's own card. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await answerClick(req, res, "cancel")
}
