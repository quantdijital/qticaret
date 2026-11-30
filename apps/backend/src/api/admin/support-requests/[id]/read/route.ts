import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { markSupportReadWorkflow } from "../../../../../workflows/support-desk"

/** POST /admin/support-requests/:id/read (the owner's): the platform's answers on it read. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { result } = await markSupportReadWorkflow(req.scope).run({
    input: { request_id: req.params["id"] ?? "" },
  })
  res.json({ request: result })
}
