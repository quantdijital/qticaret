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

/**
 * Whether "Geri al" is offered now: a reversible card inside its window,
 * done or failed (a run that failed or broke off half way keeps what it
 * wrote, and its undo).
 */
export const undoOpen = (action: ActionBlock, now: number): boolean =>
  (action.status === "done" || action.status === "failed") &&
  action.reversible &&
  minutesLeft(action.undo_until, now) > 0

// The warnings a backend without `second_confirm` marks a wide change with
const WIDE = new Set(["large_change", "all_products"])

/**
 * The question asked once more before a wide change: the server's own
 * (`second_confirm`); from a backend before it, ours with the summary when
 * a warning marks the change wide. Null: Onayla runs at once.
 */
export function secondConfirmText(t: TFunction, action: ActionBlock): string | null {
  if (action.second_confirm !== undefined) {
    return action.second_confirm?.text ?? null
  }
  return action.warnings.some((warning) => WIDE.has(warning.code))
    ? t("ai.chat.action.confirmQuestion", { summary: action.summary })
    : null
}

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
