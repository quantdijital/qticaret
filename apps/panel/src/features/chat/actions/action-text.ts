import type { TFunction } from "i18next"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import type { AiFailure } from "@/features/ai/api/suggestions"
import { failureCodeOf } from "@/features/ai/failure-text"
import type { ActionBlock, ActionStatus } from "../api/types"

/**
 * What a card says in the panel's own words: its state's badge, the time
 * left, and a failed click by the backend's key (never the key itself).
 */

/** A card as it reads now: the server's status, or what a click or the clock found. */
export type CardView = ActionStatus | "stale" | "missing"

export const STALE = "ai.action_stale"

export const TONES: Record<CardView, StatusTone> = {
  proposed: "info",
  confirmed: "info",
  undoing: "info",
  done: "success",
  undone: "neutral",
  cancelled: "neutral",
  expired: "neutral",
  failed: "danger",
  stale: "warning",
  missing: "neutral",
}

/** The card's state: a proposal past its time is expired, a failure for moved records is stale. */
export function viewOf(action: ActionBlock, now: number, missing: boolean): CardView {
  if (missing) {
    return "missing"
  }
  if (action.status === "failed" && action.error?.code === STALE) {
    return "stale"
  }
  if (action.status === "proposed" && new Date(action.expires_at).getTime() <= now) {
    return "expired"
  }
  return action.status
}

/** Whole minutes left until `iso`, at least one while any time is left; zero once past. */
export function minutesLeft(iso: string | null, now: number): number {
  if (iso === null) {
    return 0
  }
  const left = new Date(iso).getTime() - now
  return left <= 0 ? 0 : Math.ceil(left / 60_000)
}

/** Whether "Geri al" is offered now: a reversible card, done, inside its window. */
export const undoOpen = (action: ActionBlock, now: number): boolean =>
  action.status === "done" && action.reversible && minutesLeft(action.undo_until, now) > 0

/**
 * Asked twice before it runs: a change the server marks as large, or one
 * that reaches many records (a wide scope, every product).
 */
export const LARGE_COUNT = 50
export const needsSecondConfirm = (action: ActionBlock): boolean =>
  action.warnings.some((warning) => warning.code === "large_change") ||
  action.counts.changed >= LARGE_COUNT

// The backend's keys a click may meet, by the words the panel says for them
const ERRORS: Record<string, string> = {
  "ai.action_forbidden": "forbidden",
  "ai.action_not_found": "notFound",
  "ai.action_in_progress": "inProgress",
  "ai.action_expired": "expired",
  "ai.action_stale": "stale",
  "ai.action_not_open": "notOpen",
  "ai.action_undo_unavailable": "undoUnavailable",
}

/** A failed click in words: our sentence for the key, the wait for a 429, a general line otherwise. */
export function actionFailureText(t: TFunction, failure: unknown): string {
  const code = failureCodeOf(failure)
  const own = code === null ? undefined : ERRORS[code]
  if (own !== undefined) {
    return t(`ai.chat.action.errors.${own}`)
  }
  const { status, retryAfter } = (failure ?? {}) as Partial<AiFailure>
  if (status === 429) {
    return retryAfter === undefined
      ? t("ai.chat.action.errors.rateLimited")
      : `${t("ai.chat.action.errors.rateLimited")} ${t("ai.chat.retryAfter", { seconds: retryAfter })}`
  }
  return t("ai.chat.action.errors.generic")
}
