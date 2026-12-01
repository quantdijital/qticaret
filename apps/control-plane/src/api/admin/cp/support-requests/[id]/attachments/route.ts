import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffUpload } from "../../../../../../lib/support-desk/staff"
import { answeringSupportConflicts } from "../../../../../http/support-desk"
import { readSupportUpload } from "../../../../../http/support-images"
import { actorOf, paramOf } from "../../../tenants/params"

/**
 * POST /admin/cp/support-requests/:id/attachments (owner, operator,
 * finance; adr/0061 Ek "Destek talepleri", 2026-12-01): one image, its
 * bytes as the body (no body parser; 5 MB, by its length before a byte is
 * read), for the member's next reply or note on the request. Checked by
 * its bytes, re-encoded and kept pending; 400 `support.attachment_type` or
 * `support.attachment_too_large`, 409 `support.attachments_pending_full`.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const answer = await answeringSupportConflicts(res, async () =>
    staffUpload(req.scope, {
      requestId: paramOf(req, "id"),
      actor: actorOf(req),
      bytes: await readSupportUpload(req, res),
    })
  )
  if (answer) {
    res.status(201).json(answer)
  }
}
