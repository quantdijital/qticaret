import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { usageStatementOf } from "../../../../../../../../lib/ai-credits/statement"
import { statementCsv } from "../../../../../../../../lib/ai-credits/statement-csv"
import { tenantParam } from "../../../../../tenants/params"
import type { GetAiStatementType } from "../../../../../ai/validators"

/**
 * GET /admin/cp/tenants/:id/ai-credits/statement/export?period=YYYY-MM
 * (owner; docs/23): the month's statement as a CSV file, for invoicing
 * after the fact. The same reads as the statement; the download is
 * recorded in the audit log (`sensitive_read`, the route table's
 * `auditRead`): a shop's money leaving the control plane as a file.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, GetAiStatementType>,
  res: MedusaResponse
): Promise<void> {
  const tenant = await tenantParam(req)
  const statement = await usageStatementOf(
    req.scope,
    tenant.id,
    req.validatedQuery.period,
    new Date()
  )
  const file = `ai-credits-${tenant.shop_no.replace(/[^A-Za-z0-9-]/g, "")}-${statement.period}.csv`
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="${file}"`)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.status(200).send(statementCsv(statement, tenant))
}
