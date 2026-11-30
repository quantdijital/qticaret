import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { supportDeskIn } from "../../../../../workflows/modules"

/**
 * GET /admin/cp/support-requests/summary (every role): the menu's counts,
 * polled each minute: requests a shop wrote on since staff last read them,
 * and open ones waiting for staff's answer. Counts only.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.json(await supportDeskIn(req.scope).staffSummary())
}
