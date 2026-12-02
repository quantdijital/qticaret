import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ANSWER_MAX, ANSWER_MIN, QUESTION_RETENTION_DAYS } from "../../lib/marketplaces/questions"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"
import { ERASED_TEXT, knexOf } from "./questions-store"

type Container = Pick<MedusaContainer, "resolve">

/** The tab's filters: still to answer (waiting, or our answer refused), answered, all. */
export const QUESTION_FILTERS = {
  open: ["waiting", "rejected"],
  answered: ["pending_approval", "answered", "reported"],
} as const
export type QuestionFilter = keyof typeof QUESTION_FILTERS | "all"

const FIELDS = [
  "id",
  "remote_id",
  "product_main_id",
  "product_name",
  "web_url",
  "text",
  "user_name",
  "public",
  "status",
  "remote_status",
  "asked_at",
  "answer_text",
  "answered_at",
  "answer_source",
  "answer_state",
  "answer_error",
  "reject_reason",
  "erased_at",
] as const

/**
 * The Questions tab (entegrator-ozellikleri.md §7.1): a page of the
 * channel's questions, the open ones oldest first (the longest wait on
 * top), the answered newest first; a search in the text and product name.
 */
export async function listQuestions(
  container: Container,
  channel: MarketplaceChannelName,
  query: { filter: QuestionFilter; q?: string; limit: number; offset: number }
) {
  const filters: Record<string, unknown> = { channel, market: DEFAULT_MARKET }
  if (query.filter !== "all") {
    filters["status"] = [...QUESTION_FILTERS[query.filter]]
  }
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
    filters["$or"] = [{ text: { $ilike: like } }, { product_name: { $ilike: like } }]
  }
  const [questions, count] = await marketplaceOf(container).listAndCountMarketplaceQuestions(
    filters,
    {
      select: [...FIELDS],
      order: { asked_at: query.filter === "open" ? "ASC" : "DESC" },
      skip: query.offset,
      take: query.limit,
    }
  )
  const [, openCount] = await marketplaceOf(container).listAndCountMarketplaceQuestions(
    { channel, market: DEFAULT_MARKET, status: [...QUESTION_FILTERS.open] },
    { select: ["id"], take: 1 }
  )
  return {
    questions,
    count,
    open_count: openCount,
    answer_min: ANSWER_MIN,
    answer_max: ANSWER_MAX,
  }
}

/**
 * A question's words erased by hand (KVKK: the asker's request reaches
 * the shop): the text, the name and the answer blanked, the row kept as a
 * mark so a later read does not bring the words back.
 */
export async function eraseQuestion(
  container: Container,
  channel: MarketplaceChannelName,
  id: string
): Promise<void> {
  const result = await knexOf(container).raw<{ rows: { id: string }[] }>(
    `UPDATE marketplace_question
        SET text = ?, user_name = NULL, answer_text = NULL, answer_error = NULL,
            reject_reason = NULL, erased_at = COALESCE(erased_at, now()), updated_at = now()
      WHERE id = ? AND channel = ? AND market = ? AND deleted_at IS NULL
      RETURNING id`,
    [ERASED_TEXT, id, channel, DEFAULT_MARKET]
  )
  if (result.rows.length === 0) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.question_not_found")
  }
}

/** Questions past their retention (a year after their last change) dropped; their count. */
export async function purgeOldQuestions(container: Container, now: Date = new Date()) {
  const before = new Date(now.getTime() - QUESTION_RETENTION_DAYS * 24 * 60 * 60 * 1000)
  const result = await knexOf(container).raw<{ rowCount: number }>(
    `DELETE FROM marketplace_question WHERE updated_at < ?`,
    [before]
  )
  return result.rowCount
}
