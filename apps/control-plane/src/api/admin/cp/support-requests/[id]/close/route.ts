import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffStatus } from "../../../../../../lib/support-desk/staff"
import { paramOf } from "../../../tenants/params"

/** POST /admin/cp/support-requests/:id/close (owner, operator, finance). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.json(await staffStatus(req.scope, paramOf(req, "id"), "close"))
}
