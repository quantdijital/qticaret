import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { chatTurnWorkflow } from "../../../../../workflows/ai/chat-turn"
import { turnError } from "../../../../../workflows/ai/steps/assistant-turn"
import { auditContext } from "../../../../http/audit/context"
import { namedBlocks } from "../names"
import type { AdminPostChatTurnType } from "../validators"

/**
 * POST /admin/ai/chat/turns (adr/0093): one turn of the chat page for
 * the signed-in staff member. Without a `conversation_id` it opens a
 * conversation, titled from the message. Answers the conversation, the
 * person's message as kept (contact details' patterns taken out) and the
 * reply as blocks the server built, customers' aliases turned into their
 * names for this answer only (the kept reply holds none). A turn that
 * did not answer is its `ai.*` error and keeps nothing.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostChatTurnType>,
  res: MedusaResponse
): Promise<void> {
  const body = req.validatedBody
  const { result } = await chatTurnWorkflow(req.scope).run({
    input: {
      user_id: req.auth_context.actor_id,
      conversation_id: body.conversation_id ?? null,
      message: body.message,
      locale: body.locale ?? "tr",
      service: body.service ?? null,
      audit: auditContext(req),
    },
  })
  if (result.error !== null) {
    throw turnError(result.service, result.error)
  }
  if (result.turn === null) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "errors.temporarily_unavailable")
  }
  const { turn } = result
  const [blocks] = await namedBlocks(req, [{ blocks: turn.message.blocks, refs: result.customers }])
  res.json({ ...turn, message: { ...turn.message, blocks: blocks ?? turn.message.blocks } })
}
