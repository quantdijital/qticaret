import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { automationViews } from "../../../workflows/marketing/automations/summary"

/**
 * GET /admin/marketing-automations (docs/27 M4): Pazarlama >
 * Otomasyonlar' list, every automation with its switch and the last 30
 * days' sent count (aggregate, no recipient). Its switches are saved
 * where they live: the `automations` and `marketing` settings sections,
 * the stock alert's message.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ automations: await automationViews(req.scope) })
}
