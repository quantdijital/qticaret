import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffAttachment } from "../../../../../../../lib/support-desk/staff"
import { sendSupportImage } from "../../../../../../http/support-images"
import { paramOf } from "../../../../tenants/params"

/**
 * GET /admin/cp/support-requests/:id/attachments/:attachment_id (every
 * role, as the thread is): one sent image of the request, an internal
 * note's too; its bytes. One of another request, or a pending one, is a 404.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  sendSupportImage(
    res,
    await staffAttachment(req.scope, paramOf(req, "id"), paramOf(req, "attachment_id"))
  )
}
