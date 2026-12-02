import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ConflictError, ValidationError, isProviderError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { stripBuyerData } from "../../lib/marketplaces/buyer-redact"
import { issueOf } from "../../lib/marketplaces/issues"
import { answerLengthOk } from "../../lib/marketplaces/questions"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { openAdapter } from "./adapters"
import { assertRunnable, noteCallFailed, noteCallWorked } from "./core"
import { marketplaceOf } from "./listings-context"
import { claimAnswer, markAnswerFailed, markAnswerSent } from "./questions-store"

type Container = Pick<MedusaContainer, "resolve">

/** A call whose outcome we cannot know: the answer may have landed; the poll decides. */
const OUTCOME_UNKNOWN = new Set(["timeout", "outcome_unknown"])

export type AnswerOutcome = "sent" | "pending"

/**
 * Our answer to a customer question (entegrator-ozellikleri.md §7.1): the
 * question claimed by one conditional update (two clicks send once), the
 * marketplace called, the outcome marked. Refused at once: the question may
 * be answered again, the marketplace's reason kept on it (masked of
 * personal data). A call whose outcome is unknown stays `sending`; the
 * next read of the questions marks it sent (the marketplace holds it) or
 * open again (still waiting ten minutes later): never sent twice (review
 * checklist 3). No compensation: the marketplace has no call to take an
 * answer back, and nothing of ours changed before the call but the claim.
 */
export async function answerQuestion(
  container: Container,
  channel: MarketplaceChannelName,
  id: string,
  text: string,
  actorId: string | null
): Promise<AnswerOutcome> {
  const answer = text.trim()
  if (!answerLengthOk(answer)) {
    throw new ValidationError("marketplaces.question_answer_length")
  }
  await assertRunnable(container, channel, "questions")
  const adapter = await openAdapter(container, channel)
  if (!adapter.answerQuestion) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.not_supported")
  }
  const claimed = await claimAnswer(container, channel, id, answer, actorId)
  if (!claimed) {
    throw new ConflictError("marketplaces.question_not_answerable")
  }
  try {
    await adapter.answerQuestion({ market: DEFAULT_MARKET }, claimed.remote_id, answer)
  } catch (error) {
    if (isProviderError(error) && OUTCOME_UNKNOWN.has(error.providerCode)) {
      logger.warn({
        event: "marketplaces.question_answer_unknown",
        channel,
        err: errorSummary(error),
      })
      return "pending"
    }
    await noteCallFailed(container, channel, error)
    const issue = issueOf(error)
    const reason = stripBuyerData(issue.text) || issue.code
    await markAnswerFailed(container, claimed.id, reason)
    throw new ValidationError("marketplaces.question_answer_refused", {
      cause: error,
      values: { text: reason.slice(0, 500) },
    })
  }
  await markAnswerSent(container, claimed.id)
  await noteCallWorked(container, channel)
  try {
    await marketplaceOf(container).resolveIssues(
      channel,
      { subject_type: "question", subject_id: claimed.id },
      new Date()
    )
  } catch (error) {
    logger.warn({
      event: "marketplaces.question_resolve_failed",
      channel,
      err: errorSummary(error),
    })
  }
  return "sent"
}
