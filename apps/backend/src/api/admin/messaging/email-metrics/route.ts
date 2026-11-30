import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { automationEngagement } from "../../../../workflows/email-metrics/report"

/**
 * GET /admin/messaging/email-metrics (docs/27 M5): each automation's
 * opens and clicks over the last three months, estimated and counted
 * only, and whether the shop measures. Numbers only, no one named.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ metrics: await automationEngagement(req.scope) })
}
