import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerClick } from "../../view"

/**
 * POST /admin/ai/chat/actions/:id/cancel (adr/0093 Ek 2026-12-04):
 * "Vazgeç" on one's own card; and "Planı iptal et" on a planned one before
 * it runs (Ek "Planlı eylemler"), one's own, or anyone's for an owner or
 * an admin from the list.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await answerClick(req, res, "cancel")
}
