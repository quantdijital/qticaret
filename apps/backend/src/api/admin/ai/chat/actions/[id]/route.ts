import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { cardOf, ownAction } from "../view"

/**
 * GET /admin/ai/chat/actions/:id (adr/0093 Ek 2026-12-04): the person's
 * own action card as its row stands now. Runs nothing.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ action: cardOf(await ownAction(req)) })
}
