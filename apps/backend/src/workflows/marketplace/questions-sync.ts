import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { issueGroupKey } from "../../lib/marketplaces/issues"
import { ANSWER_SENDING_MS } from "../../lib/marketplaces/questions"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { stripBuyerData } from "../../lib/marketplaces/buyer-redact"
import { notificationText } from "../../lib/notifications/messages"
import { noteCallFailed, noteCallWorked } from "./core"
import { CHANNEL_NAMES, reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"
import { settleStuckAnswers } from "./questions-pending"
import { settleAnswer, upsertQuestion } from "./questions-store"
import { keepCursorAt, reportSkippedRows } from "./sync-progress"

type Container = Pick<MedusaContainer, "resolve">

const DAY_MS = 24 * 60 * 60 * 1000
/** Trendyol's window: two weeks at most a query. */
export const QUESTION_WINDOW_MS = 14 * DAY_MS
/** The first read goes this far back; later ones from the last success, an hour over it. */
export const QUESTION_FIRST_DAYS = 14
const OVERLAP_MS = 60 * 60 * 1000
/** At most this many pages a run (100,000 questions); past it the run stops, the next goes on. */
const MAX_PAGES = 500

/** Where the next read starts: the last whole read, an hour back; never past the first read's reach. */
export async function questionsSince(
  container: Container,
  channel: MarketplaceChannelName,
  now: Date
): Promise<Date> {
  const [run] = await marketplaceOf(container).listMarketplaceSyncRuns(
    { channel, market: DEFAULT_MARKET, kind: "questions" },
    { take: 1, select: ["last_success_at"] }
  )
  const floor = now.getTime() - QUESTION_FIRST_DAYS * DAY_MS
  const last = run?.last_success_at ? new Date(run.last_success_at).getTime() - OVERLAP_MS : floor
  return new Date(Math.max(floor, last))
}

/**
 * One run of the questions' read (entegrator-ozellikleri.md §7.1): the
 * questions changed since the last whole read, window by window and page
 * by page, each stored as read. A page that fails throws: the run is not a
 * success and the next starts from the same place (review checklist 5).
 * New waiting questions ring the bell once a channel and hour (grouped);
 * an answer refused after review is an issue with the marketplace's reason.
 */
export async function pollQuestions(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<{ read: number; fresh: number }> {
  const fetchQuestions = adapter.fetchQuestions?.bind(adapter)
  if (!fetchQuestions) {
    return { read: 0, fresh: 0 }
  }
  const market = { market: DEFAULT_MARKET }
  let read = 0
  let fresh = 0
  let pagesRead = 0
  const rejected: { id: string; reason: string }[] = []
  const answered: string[] = []
  let skipped = 0
  const start = await questionsSince(container, channel, now)
  let since = start
  // How far the read has come: a whole window's end, or the last change read (pages go oldest first)
  let reached = start.getTime()
  // Stopped part way: the cursor kept where the read came to, the next run goes on (O2)
  const stopAt = async (error: unknown): Promise<never> => {
    await reportSkippedRows(container, channel, "questions", skipped, now)
    if (reached > start.getTime()) {
      // The next read starts an hour before the cursor (questionsSince): nothing in between is lost
      await keepCursorAt(container, channel, "questions", new Date(reached))
    }
    throw error
  }
  while (since < now) {
    const until = new Date(Math.min(now.getTime(), since.getTime() + QUESTION_WINDOW_MS))
    for (let page = 0; ; page += 1) {
      if (pagesRead >= MAX_PAGES) {
        // A long backlog: a failure, read on from here by the next run
        await stopAt(new Error("marketplaces.questions_backlog"))
      }
      let result
      try {
        result = await fetchQuestions(market, { since, until, page })
      } catch (error) {
        await noteCallFailed(container, channel, error)
        return stopAt(error)
      }
      pagesRead += 1
      skipped += result.skipped ?? 0
      for (const question of result.items) {
        const stored = await upsertQuestion(container, channel, question, now)
        read += 1
        const changed = question.changedAt?.getTime() ?? 0
        if (changed > reached && changed <= until.getTime()) {
          reached = changed
        }
        if (stored.inserted && stored.status === "waiting") {
          fresh += 1
        }
        await settleOurAnswer(container, stored, now, rejected, answered)
      }
      if (page + 1 >= result.pages) {
        break
      }
    }
    reached = until.getTime()
    since = until
  }
  await noteCallWorked(container, channel)
  await reportSkippedRows(container, channel, "questions", skipped, now)
  await settleStuckAnswers(container, channel, adapter, now).catch((error: unknown) => {
    logger.warn({ event: "marketplaces.question_stuck_failed", channel, err: errorSummary(error) })
  })
  if (fresh > 0) {
    await ringNewQuestions(container, channel, fresh, now)
  }
  if (rejected.length > 0) {
    await reportIssues(
      container,
      channel,
      rejected.map((each) => ({
        subject_type: "question" as const,
        subject_id: each.id,
        trigger: "question_answer_rejected" as const,
        issue: {
          code: "rejected" as const,
          transient: false,
          text: stripBuyerData(each.reason) || "REJECTED",
          severity: "error" as const,
        },
      })),
      now
    )
  }
  if (answered.length > 0) {
    await marketplaceOf(container)
      .resolveIssues(channel, { subject_type: "question", subject_ids: answered }, now)
      .catch((error: unknown) => {
        logger.warn({
          event: "marketplaces.question_resolve_failed",
          channel,
          err: errorSummary(error),
        })
      })
  }
  return { read, fresh }
}

async function settleOurAnswer(
  container: Container,
  stored: Awaited<ReturnType<typeof upsertQuestion>>,
  now: Date,
  rejected: { id: string; reason: string }[],
  answered: string[]
): Promise<void> {
  const held = stored.status === "pending_approval" || stored.status === "answered"
  if (stored.answer_state === "sending") {
    const attempted = stored.answer_attempted_at
      ? new Date(stored.answer_attempted_at).getTime()
      : 0
    if (held) {
      await settleAnswer(container, stored.id, "sending", "sent", null)
    } else if (stored.status === "waiting" && now.getTime() - attempted > ANSWER_SENDING_MS) {
      await settleAnswer(container, stored.id, "sending", "failed", "outcome_unknown")
    }
    return
  }
  if (stored.answer_state === "sent" && stored.status === "rejected") {
    if (await settleAnswer(container, stored.id, "sent", "rejected", stored.reject_reason)) {
      rejected.push({ id: stored.id, reason: stored.reject_reason ?? "" })
    }
    return
  }
  if (held) {
    answered.push(stored.id)
  }
}

/** The bell for new questions, one a channel and hour (Medusa keeps one per idempotency key). */
async function ringNewQuestions(
  container: Container,
  channel: MarketplaceChannelName,
  count: number,
  at: Date
): Promise<void> {
  const groupKey = issueGroupKey(channel, DEFAULT_MARKET, "question_new", at)
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      trigger_type: "marketplaces.question_new",
      resource_id: channel,
      resource_type: "marketplace_channel",
      idempotency_key: `marketplaces.${groupKey}`,
      data: {
        kind: "marketplace_issue",
        channel,
        trigger: "question_new",
        group_key: groupKey,
        count,
        ...notificationText("marketplaces.question_new", {
          channel: CHANNEL_NAMES[channel],
          count,
        }),
      },
    })
  } catch (error) {
    logger.warn({ event: "marketplaces.question_alert_failed", channel, err: errorSummary(error) })
  }
}

/** The job's run: one at a time a channel (its questions key). */
export const pollQuestionsLocked = (
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter
) =>
  underChannelLock(container, channel, "questions", () =>
    pollQuestions(container, channel, adapter)
  )
