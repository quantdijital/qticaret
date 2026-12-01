import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { supportAttachmentQuerySchema } from "@qticaret/types/control-plane"
import { shopAttachment } from "../../../../../lib/support-desk/tenant"
import { sendSupportImage } from "../../../../http/support-images"
import { supportCaller } from "../../../../http/support-desk"

/**
 * GET /tenant-api/v1/support/attachment?request_id=&id= (a shop, signed):
 * one image of a public message on one of the signer's own requests, its
 * bytes. An internal note's image, a pending one and another shop's are
 * each a 404, as none is.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = supportCaller(req, res, supportAttachmentQuerySchema, req.query)
  if (caller) {
    sendSupportImage(
      res,
      await shopAttachment(req.scope, caller.tenantId, caller.body.request_id, caller.body.id)
    )
  }
}
