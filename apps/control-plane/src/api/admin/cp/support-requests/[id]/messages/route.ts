import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { staffPost } from "../../../../../../lib/support-desk/staff"
import { answeringSupportConflicts } from "../../../../../http/support-desk"
import { actorOf, paramOf } from "../../../tenants/params"
import type { PostSupportMessageType } from "../../validators"

/**
 * POST /admin/cp/support-requests/:id/messages (owner, operator, finance):
 * a reply the shop reads under the member's name, or an internal note it
 * never sees. Recorded without its words.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostSupportMessageType>,
  res: MedusaResponse
): Promise<void> {
  const answer = await answeringSupportConflicts(res, () =>
    staffPost(req.scope, {
      requestId: paramOf(req, "id"),
      actor: actorOf(req),
      body: req.validatedBody.body,
      internal: req.validatedBody.internal,
      attachmentIds: req.validatedBody.attachment_ids,
    })
  )
  if (answer) {
    res.json(answer)
  }
}
