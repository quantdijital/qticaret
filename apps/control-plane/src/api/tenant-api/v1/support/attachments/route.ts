import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "zod"
import { uploadShopAttachment } from "../../../../../lib/support-desk/tenant"
import { rawBodyKept } from "../../../../http/raw-body"
import { answeringSupportConflicts, supportCaller } from "../../../../http/support-desk"

/**
 * POST /tenant-api/v1/support/attachments (a shop, signed; adr/0061 Ek
 * "Destek talepleri", 2026-12-01): one image, its bytes as the body (read
 * raw and held to 5 MB before the signature over them is checked), for
 * the shop's next message. Checked by its bytes, re-encoded and kept
 * pending under the signer's id; 400 `support.attachment_type` or
 * `support.attachment_too_large`, 409 `support.attachments_pending_full`.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const caller = supportCaller(req, res, z.strictObject({}), req.query)
  if (caller) {
    const answer = await answeringSupportConflicts(res, () =>
      uploadShopAttachment(req.scope, caller.tenantId, rawBodyKept(req) ?? Buffer.alloc(0))
    )
    if (answer) {
      res.status(201).json(answer)
    }
  }
}
