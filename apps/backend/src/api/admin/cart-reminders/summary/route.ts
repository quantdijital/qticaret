import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readCartReminderSummary } from "./read"

/**
 * GET /admin/cart-reminders/summary (F10.7): what the last 30 days'
 * reminders did, for Settings > Marketing: sent, followed back to the
 * cart, and the carts that became an order.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ summary: await readCartReminderSummary(req.scope) })
}
