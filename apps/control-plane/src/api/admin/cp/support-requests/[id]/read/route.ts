import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffRead } from "../../../../../../lib/support-desk/staff"
import { paramOf } from "../../../tenants/params"

/** POST /admin/cp/support-requests/:id/read (owner, operator, finance): the team has read it. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.json(await staffRead(req.scope, paramOf(req, "id")))
}
