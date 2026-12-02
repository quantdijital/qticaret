import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { answerQuestion } from "../../../../../../../workflows/marketplace/questions-answer"
import type { AdminPostQuestionAnswerType } from "../../../finance-validators"
import { questionIdOf } from "../../../finance-validators"
import { channelOf } from "../../../validators"

/**
 * `POST /admin/marketplaces/:channel/questions/:id/answer`: our answer sent
 * to the marketplace (10–2000 characters), once: a second click or a
 * second member is 409. `pending` when the call's outcome is unknown: the
 * next read of the questions decides it.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostQuestionAnswerType>,
  res: MedusaResponse
): Promise<void> {
  const id = questionIdOf(req)
  const outcome = await answerQuestion(
    req.scope,
    channelOf(req),
    id,
    req.validatedBody.text,
    req.auth_context.actor_id || null
  )
  res.json({ id, outcome })
}
