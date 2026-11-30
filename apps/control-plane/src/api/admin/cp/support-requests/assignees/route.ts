import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { assignees } from "../../../../../lib/support-desk/staff"

/** GET /admin/cp/support-requests/assignees (every role): the staff a request may be given to. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ assignees: await assignees(req.scope) })
}
