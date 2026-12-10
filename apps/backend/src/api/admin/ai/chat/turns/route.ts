import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerChatTurn, refuseRepeat, repeatOf } from "../turn"
import type { AdminPostChatTurnType } from "../validators"

/**
 * POST /admin/ai/chat/turns (adr/0093): one turn of the chat page for
 * the signed-in staff member. Without a `conversation_id` it opens a
 * conversation, titled from the message. Answers the conversation, the
 * person's message as kept (contact details' patterns taken out) and the
 * reply as blocks the server built, customers' aliases turned into their
 * names for this answer only (the kept reply holds none). A turn that
 * did not answer is its `ai.*` error and keeps nothing. The same turn
 * with its live steps is `POST …/turns/stream`. A `turn_id` sent before is
 * a 409 `ai.chat_turn_in_progress` and runs nothing (`refuseRepeat`).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostChatTurnType>,
  res: MedusaResponse
): Promise<void> {
  const repeat = await repeatOf(req)
  if (repeat !== null) {
    refuseRepeat(req, res, repeat)
    return
  }
  res.json(await answerChatTurn(req, null))
}
