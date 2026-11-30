import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffThread } from "../../../../../lib/support-desk/staff"
import { paramOf } from "../../tenants/params"

/**
 * GET /admin/cp/support-requests/:id (every role; the read is recorded):
 * one request, its messages and staff's internal notes, oldest first.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.json(await staffThread(req.scope, paramOf(req, "id")))
}
