import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { AI_CHAT_MODULE } from "../../../../../modules/ai-chat"
import type AiChatModuleService from "../../../../../modules/ai-chat/service"
import { conversationView } from "../../../../../workflows/ai/steps/chat-save"
import type { AdminGetChatConversationsType } from "../validators"

/**
 * GET /admin/ai/chat/conversations (adr/0093 §5): the signed-in staff
 * member's own conversations, the latest touched first. Nobody else's is
 * ever listed, whatever their role.
 */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, AdminGetChatConversationsType>,
  res: MedusaResponse
): Promise<void> {
  const { limit, offset } = req.validatedQuery
  const { conversations, count } = await req.scope
    .resolve<AiChatModuleService>(AI_CHAT_MODULE)
    .listFor(req.auth_context.actor_id, { limit, offset })
  res.json({ conversations: conversations.map(conversationView), count })
}
