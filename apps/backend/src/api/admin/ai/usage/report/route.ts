import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { aiUsageReport } from "../../../../../workflows/ai/usage-report"
import type { AdminGetAiUsageReportType } from "../../validators"

/**
 * GET /admin/ai/usage/report?period=&from=&to= ("Yapay zekâ kullanımı"):
 * a period's AI calls and credits in all, by task, by staff member (named),
 * by funding path and by Turkey day. Owner and admin only
 * (`permission-rules.ts`, `/admin/ai/usage*`); never the service's cost.
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetAiUsageReportType>,
  res: MedusaResponse
): Promise<void> {
  const query = req.validatedQuery as AdminGetAiUsageReportType
  res.setHeader("Cache-Control", "no-store")
  res.json(await aiUsageReport(req.scope, query))
}
