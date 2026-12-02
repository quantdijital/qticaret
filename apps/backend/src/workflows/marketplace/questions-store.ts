import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, generateEntityId } from "@medusajs/framework/utils"
import type { RemoteQuestion } from "../../lib/marketplaces/questions"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"

type Container = Pick<MedusaContainer, "resolve">

export const knexOf = (container: Container) =>
  container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)

/** A stored question after a read: whether it is new, and where our answer stands. */
export interface StoredQuestion {
  id: string
  inserted: boolean
  status: string
  answer_state: string | null
  answer_attempted_at: Date | null
  reject_reason: string | null
}

/** What an erased question keeps of its words (KVKK): nothing. */
export const ERASED_TEXT = ""

/**
 * One question as read, written in one statement (review checklist 9): a
 * new one inserted, a known one's marketplace fields updated. Our answer's
 * send (`answer_state`) is never written here: the claim and its outcome
 * are conditional updates of their own. An erased question keeps no text,
 * read again or not.
 */
export async function upsertQuestion(
  container: Container,
  channel: MarketplaceChannelName,
  question: RemoteQuestion,
  at: Date
): Promise<StoredQuestion> {
  const result = await knexOf(container).raw<{ rows: StoredQuestion[] }>(
    `INSERT INTO marketplace_question AS q
       (id, channel, market, remote_id, product_main_id, product_name, web_url, text, user_name,
        public, status, remote_status, asked_at, answer_text, answered_at, answer_source,
        reject_reason, last_read_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
             CASE WHEN CAST(? AS text) IS NULL THEN NULL ELSE 'remote' END, ?, ?)
     ON CONFLICT (channel, market, remote_id) WHERE deleted_at IS NULL DO UPDATE SET
       product_main_id = EXCLUDED.product_main_id,
       product_name = EXCLUDED.product_name,
       web_url = EXCLUDED.web_url,
       text = CASE WHEN q.erased_at IS NULL THEN EXCLUDED.text ELSE q.text END,
       user_name = CASE WHEN q.erased_at IS NULL THEN EXCLUDED.user_name ELSE NULL END,
       public = EXCLUDED.public,
       status = EXCLUDED.status,
       remote_status = EXCLUDED.remote_status,
       answer_text = CASE WHEN q.erased_at IS NULL
                          THEN COALESCE(EXCLUDED.answer_text, q.answer_text) ELSE NULL END,
       answered_at = COALESCE(EXCLUDED.answered_at, q.answered_at),
       answer_source = CASE
         WHEN q.answer_state IN ('sent', 'sending') THEN 'ours'
         WHEN EXCLUDED.answer_text IS NOT NULL THEN 'remote'
         ELSE q.answer_source END,
       reject_reason = CASE WHEN q.erased_at IS NULL THEN EXCLUDED.reject_reason ELSE NULL END,
       last_read_at = EXCLUDED.last_read_at,
       updated_at = now()
     RETURNING id, (xmax = 0) AS inserted, status, answer_state, answer_attempted_at, reject_reason`,
    [
      generateEntityId(undefined, "mpq"),
      channel,
      DEFAULT_MARKET,
      question.remoteId,
      question.productMainId,
      question.productName,
      question.webUrl,
      question.text,
      question.userName,
      question.public,
      question.status,
      question.remoteStatus,
      question.askedAt,
      question.answerText,
      question.answeredAt,
      question.answerText,
      question.rejectReason,
      at,
    ]
  )
  const row = result.rows[0]
  if (!row) {
    throw new Error("marketplace_question: the upsert returned no row")
  }
  return row
}

/**
 * Our answer's send decided from the marketplace's state (review checklist
 * 3, 4): an answer it holds (awaiting approval, answered) was sent, even
 * when the run that sent it died before marking it; still waiting past the
 * send's time, it did not land and may be written again; refused after
 * review, it is `rejected` and may be written again. Conditional on the
 * state read: a newer claim is never overwritten.
 */
export async function settleAnswer(
  container: Container,
  id: string,
  from: string,
  to: "sent" | "failed" | "rejected",
  error: string | null
): Promise<boolean> {
  const result = await knexOf(container).raw<{ rows: { id: string }[] }>(
    `UPDATE marketplace_question
        SET answer_state = ?, answer_error = ?, updated_at = now()
      WHERE id = ? AND answer_state = ? AND deleted_at IS NULL
      RETURNING id`,
    [to, error, id, from]
  )
  return result.rows.length > 0
}

/**
 * Takes a question for one answer (review checklist 3, 9): of two clicks
 * or two staff only one sends. A question still waiting, or refused, with
 * no answer of ours in flight or held.
 */
export async function claimAnswer(
  container: Container,
  channel: MarketplaceChannelName,
  id: string,
  text: string,
  actorId: string | null
): Promise<{ id: string; remote_id: string } | null> {
  const result = await knexOf(container).raw<{ rows: { id: string; remote_id: string }[] }>(
    `UPDATE marketplace_question
        SET answer_state = 'sending', answer_attempted_at = now(), answer_error = NULL,
            answer_text = ?, answered_by = ?, answer_source = 'ours', updated_at = now()
      WHERE id = ? AND channel = ? AND market = ? AND deleted_at IS NULL AND erased_at IS NULL
        AND status IN ('waiting', 'rejected')
        AND (answer_state IS NULL OR answer_state IN ('failed', 'rejected'))
      RETURNING id, remote_id`,
    [text, actorId, id, channel, DEFAULT_MARKET]
  )
  return result.rows[0] ?? null
}

/** The send done: held by the marketplace for its review. */
export async function markAnswerSent(container: Container, id: string): Promise<void> {
  await knexOf(container).raw(
    `UPDATE marketplace_question
        SET answer_state = 'sent', status = 'pending_approval', answered_at = now(),
            reject_reason = NULL, updated_at = now()
      WHERE id = ? AND answer_state = 'sending' AND deleted_at IS NULL`,
    [id]
  )
}

/** A send refused at once: the question may be answered again, the reason kept. */
export async function markAnswerFailed(
  container: Container,
  id: string,
  error: string
): Promise<void> {
  await knexOf(container).raw(
    `UPDATE marketplace_question
        SET answer_state = 'failed', answer_error = ?, updated_at = now()
      WHERE id = ? AND answer_state = 'sending' AND deleted_at IS NULL`,
    [error.slice(0, 2000), id]
  )
}
