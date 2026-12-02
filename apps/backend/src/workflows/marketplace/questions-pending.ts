import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { ANSWER_SENDING_MS } from "../../lib/marketplaces/questions"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { knexOf, settleAnswer, upsertQuestion } from "./questions-store"

type Container = Pick<MedusaContainer, "resolve">

/** A send whose question cannot be read this long is given up: "check on the marketplace". */
export const ANSWER_GIVE_UP_MS = 6 * ANSWER_SENDING_MS
/** A run settles at most this many stuck sends. */
const STUCK_TAKE = 50

/**
 * Answers left `sending` past their time (security review O1): the window
 * read settles one only when the question changed, so a question the
 * marketplace never touched again would stay `sending` and could never be
 * answered. Each is read by its id: held by the marketplace, it was sent;
 * still waiting (or gone), it did not land and may be written again. With
 * no read by id, or the read failing past the give-up time, it is marked
 * failed with `outcome_unknown`: the panel says to check the marketplace
 * before writing again. Conditional on `sending`: a newer claim is never
 * overwritten.
 */
export async function settleStuckAnswers(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: Pick<MarketplaceAdapter, "fetchQuestion">,
  now: Date
): Promise<number> {
  const result = await knexOf(container).raw<{
    rows: { id: string; remote_id: string; answer_attempted_at: Date | string | null }[]
  }>(
    `SELECT id, remote_id, answer_attempted_at FROM marketplace_question
      WHERE channel = ? AND market = ? AND answer_state = 'sending' AND deleted_at IS NULL
        AND (answer_attempted_at IS NULL OR answer_attempted_at < ?)
      ORDER BY answer_attempted_at ASC NULLS FIRST
      LIMIT ?`,
    [channel, DEFAULT_MARKET, new Date(now.getTime() - ANSWER_SENDING_MS), STUCK_TAKE]
  )
  let settled = 0
  for (const row of result.rows) {
    const attempted = row.answer_attempted_at ? new Date(row.answer_attempted_at).getTime() : 0
    const givenUp = now.getTime() - attempted > ANSWER_GIVE_UP_MS
    if (!adapter.fetchQuestion) {
      settled += Number(
        await settleAnswer(container, row.id, "sending", "failed", "outcome_unknown")
      )
      continue
    }
    let question
    try {
      question = await adapter.fetchQuestion({ market: DEFAULT_MARKET }, row.remote_id)
    } catch (error) {
      logger.warn({
        event: "marketplaces.question_answer_check_failed",
        channel,
        err: errorSummary(error),
      })
      if (givenUp) {
        settled += Number(
          await settleAnswer(container, row.id, "sending", "failed", "outcome_unknown")
        )
      }
      continue
    }
    if (question) {
      await upsertQuestion(container, channel, question, now)
    }
    const held = question?.status === "pending_approval" || question?.status === "answered"
    settled += Number(
      await settleAnswer(
        container,
        row.id,
        "sending",
        held ? "sent" : "failed",
        held ? null : "outcome_unknown"
      )
    )
  }
  return settled
}
