import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MAX_CONVERSATION_MESSAGES } from "../../../../../../lib/ai/chat/history"
import { AI_CHAT_MODULE } from "../../../../../../modules/ai-chat"
import type AiChatModuleService from "../../../../../../modules/ai-chat/service"
import { conversationView, messageView } from "../../../../../../workflows/ai/steps/chat-save"
import { chatConversationGone } from "../../../../../../workflows/ai/steps/chat-turn"
import { CHAT_CONVERSATION_ID } from "../../validators"
import type { AdminPatchChatConversationType } from "../../validators"

const chatOf = (req: AuthenticatedMedusaRequest) =>
  req.scope.resolve<AiChatModuleService>(AI_CHAT_MODULE)

/** The id in the path when it reads as one of ours; anything else is no conversation. */
function idOf(req: AuthenticatedMedusaRequest): string {
  const id = req.params["id"] ?? ""
  if (!CHAT_CONVERSATION_ID.test(id)) {
    throw chatConversationGone()
  }
  return id
}

/**
 * GET /admin/ai/chat/conversations/:id (adr/0093 §5): the signed-in
 * staff member's own conversation with its messages as the panel draws
 * them. Another's, whatever the asker's role, is 404 like one that never
 * was.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const chat = chatOf(req)
  const conversation = await chat.findFor(req.auth_context.actor_id, idOf(req))
  if (conversation === null) {
    throw chatConversationGone()
  }
  const messages = await chat.messagesOf(conversation.id, MAX_CONVERSATION_MESSAGES + 2)
  res.json({
    conversation: conversationView(conversation),
    messages: messages.map(messageView),
  })
}

/** PATCH /admin/ai/chat/conversations/:id: one's own conversation renamed. */
export async function PATCH(
  req: AuthenticatedMedusaRequest<AdminPatchChatConversationType>,
  res: MedusaResponse
): Promise<void> {
  const conversation = await chatOf(req).rename(
    req.auth_context.actor_id,
    idOf(req),
    req.validatedBody.title
  )
  if (conversation === null) {
    throw chatConversationGone()
  }
  res.json({ conversation: conversationView(conversation) })
}

/** DELETE /admin/ai/chat/conversations/:id: one's own conversation and its messages, for good. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const id = idOf(req)
  if (!(await chatOf(req).remove(req.auth_context.actor_id, id))) {
    throw chatConversationGone()
  }
  res.status(200).json({ id, deleted: true })
}
