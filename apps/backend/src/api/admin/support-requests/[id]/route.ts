import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readSupportThread } from "../../../../lib/control-plane/support-desk"
import { unwrap } from "../../../../lib/support-desk/shop"

/**
 * GET /admin/support-requests/:id (the owner's): one request and its
 * messages, the platform's internal notes never among them.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json(unwrap(await readSupportThread(req.params["id"] ?? "")))
}
