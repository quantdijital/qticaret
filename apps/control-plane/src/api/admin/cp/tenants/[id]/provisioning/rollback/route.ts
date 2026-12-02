import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { startFromRequest } from "../../../provisioning"

/**
 * POST /admin/cp/tenants/:id/provisioning/rollback (owner, operator,
 * step-up): "Önceki imaja dön" (F16, adr/0091 §5), the shop back on the
 * images it ran before its last upgrade. Images only: no data is
 * restored (the restore runbook is the data's way back). Its steps follow
 * on the run; recorded in the audit log as every action here.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  await startFromRequest(req, res, "rollback")
}
