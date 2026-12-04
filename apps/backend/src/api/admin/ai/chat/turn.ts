import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  claimTurn,
  finishTurn,
  releaseTurn,
  turnClaimStore,
} from "../../../../lib/ai/chat/turn-claim"
import type { TurnClaim } from "../../../../lib/ai/chat/turn-claim"
import { errorSummary, logger } from "../../../../lib/logging"
import { chatTurnWorkflow } from "../../../../workflows/ai/chat-turn"
import { turnError } from "../../../../workflows/ai/steps/assistant-turn"
import type { ChatSaved } from "../../../../workflows/ai/steps/chat-save"
import { auditContext } from "../../../http/audit/context"
import { forDashboard } from "../../../http/dashboard-messages"
import { logRejection } from "../../../http/reject"
import { ensureRequestId } from "../../../http/request-id"
import { namedBlocks } from "./names"
import type { AdminPostChatTurnType } from "./validators"

type ChatTurnRequest = AuthenticatedMedusaRequest<AdminPostChatTurnType>

/** The key a repeated turn is refused with (adr/0093 Ek 2026-12-03). */
export const TURN_IN_PROGRESS = "ai.chat_turn_in_progress"

/** A turn sent before: still running, or answered into a conversation. */
export type RepeatedTurn = Exclude<TurnClaim, { state: "claimed" }>

/**
 * Claims the body's `turn_id` for the person before anything runs; null
 * when the turn is this request's (or came with no id, an older panel).
 */
export async function repeatOf(req: ChatTurnRequest): Promise<RepeatedTurn | null> {
  const turnId = req.validatedBody.turn_id
  if (turnId === undefined) {
    return null
  }
  const claim = await claimTurn(turnClaimStore(), req.auth_context.actor_id, turnId)
  return claim.state === "claimed" ? null : claim
}

/** 409 for a repeat: nothing run, nothing charged; an answered one names its conversation. */
export function refuseRepeat(
  req: ChatTurnRequest,
  res: MedusaResponse,
  repeat: RepeatedTurn
): void {
  const requestId = ensureRequestId(req, res)
  logRejection(req, requestId, { status: 409, type: "conflict", reason: TURN_IN_PROGRESS })
  res.status(409).json({
    ...forDashboard(req, { type: "conflict", message: TURN_IN_PROGRESS }),
    ...(repeat.state === "done" ? { conversation_id: repeat.conversation_id } : {}),
    request_id: requestId,
  })
}

/** What follows a claimed turn; a store that fails here only loses the repeat's answer. */
async function settleClaim(req: ChatTurnRequest, conversationId: string | null): Promise<void> {
  const turnId = req.validatedBody.turn_id
  if (turnId === undefined) {
    return
  }
  const userId = req.auth_context.actor_id
  try {
    await (conversationId === null
      ? releaseTurn(turnClaimStore(), userId, turnId)
      : finishTurn(turnClaimStore(), userId, turnId, conversationId))
  } catch (error) {
    logger.warn({ event: "ai.chat_turn_claim_failed", err: errorSummary(error) }, "turn claim")
  }
}

/**
 * One turn of the chat page as both turn routes answer it (adr/0093): the
 * workflow run for the signed-in person, its refusal raised, the reply's
 * customers' aliases turned into their names for this answer only.
 * `progressId` is the streaming route's listener for the live steps
 * (`lib/ai/chat/progress.ts`), null for the plain route. The caller has
 * claimed the turn (`repeatOf`): answered, a repeat is told where it
 * went; failed, it may be sent again.
 */
export async function answerChatTurn(
  req: ChatTurnRequest,
  progressId: string | null
): Promise<ChatSaved & { notes_used: number }> {
  let ran: Awaited<ReturnType<typeof runChatTurn>>
  try {
    ran = await runChatTurn(req, progressId)
  } catch (error) {
    await settleClaim(req, null)
    throw error
  }
  // Kept and charged from here: a repeat is pointed at it, whatever follows
  const { turn, customers, notes_used } = ran
  await settleClaim(req, turn.conversation.id)
  const [blocks] = await namedBlocks(req, [{ blocks: turn.message.blocks, refs: customers }])
  return {
    ...turn,
    message: { ...turn.message, blocks: blocks ?? turn.message.blocks },
    notes_used,
  }
}

/** The workflow's run: the turn kept, or its refusal raised. */
async function runChatTurn(req: ChatTurnRequest, progressId: string | null) {
  const body = req.validatedBody
  const { result } = await chatTurnWorkflow(req.scope).run({
    input: {
      user_id: req.auth_context.actor_id,
      conversation_id: body.conversation_id ?? null,
      message: body.message,
      locale: body.locale ?? "tr",
      service: body.service ?? null,
      audit: auditContext(req),
      route: progressId === null ? "POST /admin/ai/chat/turns" : "POST /admin/ai/chat/turns/stream",
      progress_id: progressId,
    },
  })
  if (result.error !== null) {
    throw turnError(result.service, result.error)
  }
  if (result.turn === null) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "errors.temporarily_unavailable")
  }
  return { turn: result.turn, customers: result.customers, notes_used: result.notes_used }
}
