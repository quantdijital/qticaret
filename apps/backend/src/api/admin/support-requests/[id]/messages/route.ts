import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { postSupportMessageWorkflow } from "../../../../../workflows/support-desk"
import { AUDIT_RESOURCE_ID } from "../../../../http/audit/notes"
import type { AdminPostSupportMessageType } from "../../validators"

/** POST /admin/support-requests/:id/messages (the owner's): an answer on the request. */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostSupportMessageType>,
  res: MedusaResponse
): Promise<void> {
  const { result } = await postSupportMessageWorkflow(req.scope).run({
    input: {
      request_id: req.params["id"] ?? "",
      body: req.validatedBody.body,
      attachment_ids: req.validatedBody.attachment_ids,
      user_id: req.auth_context.actor_id,
    },
  })
  res.locals[AUDIT_RESOURCE_ID] = result.id
  res.json({ request: result })
}
