import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { checkAiCredits } from "../../../../workflows/ai/credit-alert"
import { aiCreditsView } from "../../../../workflows/ai/credits-view"

/**
 * GET /admin/ai/credits (adr/0085 §3, §4): the platform's credits for the
 * panel's card: the month's grant and bought credits left, the day's cap,
 * each task's credits, the top-up packs and the open request. Only
 * `{ available: false }` while the flag is off or the credits cannot be
 * used. Owner and admin only (`permission-rules.ts`); the status is the
 * one kept 60 seconds, never asked afresh from here.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const view = await aiCreditsView(req.scope)
  res.json(view)
  // A wallet read is a moment to warn or forget (a top-up): the same kept status, after the
  // answer and never awaited (it never throws), so the read stays as cheap as before
  if (view.available) {
    void checkAiCredits(req.scope)
  }
}
