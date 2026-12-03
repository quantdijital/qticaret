import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { chatTurnWorkflow } from "../../../../workflows/ai/chat-turn"
import { turnError } from "../../../../workflows/ai/steps/assistant-turn"
import type { ChatSaved } from "../../../../workflows/ai/steps/chat-save"
import { auditContext } from "../../../http/audit/context"
import { namedBlocks } from "./names"
import type { AdminPostChatTurnType } from "./validators"

/**
 * One turn of the chat page as both turn routes answer it (adr/0093): the
 * workflow run for the signed-in person, its refusal raised, the reply's
 * customers' aliases turned into their names for this answer only.
 * `progressId` is the streaming route's listener for the live steps
 * (`lib/ai/chat/progress.ts`), null for the plain route.
 */
export async function answerChatTurn(
  req: AuthenticatedMedusaRequest<AdminPostChatTurnType>,
  progressId: string | null
): Promise<ChatSaved> {
  const body = req.validatedBody
  const { result } = await chatTurnWorkflow(req.scope).run({
    input: {
      user_id: req.auth_context.actor_id,
      conversation_id: body.conversation_id ?? null,
      message: body.message,
      locale: body.locale ?? "tr",
      service: body.service ?? null,
      audit: auditContext(req),
      progress_id: progressId,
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
  return { ...turn, message: { ...turn.message, blocks: blocks ?? turn.message.blocks } }
}
