import { isProviderError } from "../errors"
import type { MarketplaceChannelName } from "./types"

/**
 * Every marketplace failure as one shape (docs/entegrasyonlar/pazaryeri-
 * standardi.md §2): the jobs, the issue list and the alerts decide on
 * `code`, never on the marketplace's text. The marketplace's sentence is
 * kept as it came (made safe by the client's `providerText`), shown beside
 * our own summary, never translated or cut.
 */

export const ISSUE_CODES = [
  // A call
  "auth",
  "forbidden",
  "not_found",
  "rate_limited",
  "unavailable",
  "invalid_response",
  // A listing's line
  "rejected",
  "needs_document",
  "missing_attribute",
  "invalid_value",
  "brand_unknown",
  "category_closed",
  "duplicate",
  "price_out_of_range",
  "image_invalid",
  // Found before sending (T-P3): never reach the marketplace
  "barcode_missing",
  "inventory_untracked",
  "key_changed",
  "mapping_missing",
  "duplicate_barcode",
  "product_not_published",
  // An order, a package, a price
  "state_conflict",
  "already_sent",
  "unmatched_sku",
  "oversold",
  "no_try_price",
  // T-P4: the struck-through price cut to the channel's ten-day lowest
  "price_reference_capped",
  // The product import (adr/0092 Ek 2026-12-03): an item not made, one waiting for the shop, a picture
  "import_failed",
  "import_conflict",
  "import_image_failed",
  // A variant of a product the channel's import made whose listing there could not be linked:
  // never created as a second listing by a content send (PR #690 review O3)
  "listing_unlinked",
  "unknown",
] as const
export type IssueCode = (typeof ISSUE_CODES)[number]

/**
 * The stock-price sync's own problems: raised once per cause (the
 * listing's hash keeps them from coming again) and closed by the sync
 * when the line goes. A content send or a status read does not close
 * them (walk defect 4: closed while the cause stood, the issue came and
 * went instead of staying open once).
 */
export const STOCK_OWNED_CODES: readonly IssueCode[] = [
  "no_try_price",
  "inventory_untracked",
  "price_out_of_range",
  "price_reference_capped",
]

/** What a listing's content send or status read closes: every code but the stock sync's. */
export const CONTENT_CLOSABLE_CODES: readonly IssueCode[] = ISSUE_CODES.filter(
  (code) => !STOCK_OWNED_CODES.includes(code)
)

/**
 * What a content send closes on a line whose pre-send check passed
 * (PR #690 review O4): the content codes, and of the stock sync's codes
 * the ones that very check raises too (`listing-build.ts`): the stock
 * tracked; a lira price only on a create (an update does not check it,
 * so its open `no_try_price` stays the stock sync's). Never the price
 * range or the ten-day cap.
 */
export function buildCloses(op: "create" | "update"): readonly IssueCode[] {
  return [
    ...CONTENT_CLOSABLE_CODES,
    "inventory_untracked",
    ...(op === "create" ? (["no_try_price"] as const) : []),
  ]
}

export interface MarketplaceIssue {
  code: IssueCode
  /** Whether trying again unchanged may work: the job keeps it queued. */
  transient: boolean
  /** The marketplace's own code. */
  remoteCode?: string
  /** The marketplace's sentence, as it came (personal data and the account's values masked). */
  text: string
  /** The field the "fix" link opens. */
  field?: string
  severity: "error" | "warning"
}

const UNAVAILABLE_CODES = new Set([
  "network_error",
  "timeout",
  "circuit_open",
  "outcome_unknown",
  "aborted",
])

const TRANSIENT: ReadonlySet<IssueCode> = new Set(["rate_limited", "unavailable"])

/** The code of a failed call, read from the shared client's `ProviderError`. */
export function issueCodeOf(error: unknown): IssueCode {
  if (!isProviderError(error)) {
    return "unknown"
  }
  const code = error.providerCode
  switch (code) {
    case "http_401":
      return "auth"
    case "http_403":
      return "forbidden"
    case "http_404":
      return "not_found"
    case "http_429":
    case "rate_limited":
      return "rate_limited"
    case "invalid_response":
      return "invalid_response"
  }
  if (UNAVAILABLE_CODES.has(code) || /^http_5\d\d$/.test(code)) {
    return "unavailable"
  }
  if (code.startsWith("error_") || /^http_4\d\d$/.test(code)) {
    return "rejected"
  }
  return "unknown"
}

/** A failed call as an issue: its code, whether it may pass later, the marketplace's text. */
export function issueOf(error: unknown): MarketplaceIssue {
  const code = issueCodeOf(error)
  const remote = isProviderError(error) ? error.providerCode : undefined
  return {
    code,
    transient: TRANSIENT.has(code),
    ...(remote?.startsWith("error_") ? { remoteCode: remote.slice("error_".length) } : {}),
    text: (isProviderError(error) ? error.providerMessage : undefined) ?? "",
    severity: "error",
  }
}

/** The alerts' kinds (standard §3); each is `marketplaces.<trigger>` in the bell. */
export const ISSUE_TRIGGERS = [
  "listing_rejected",
  "listing_needs_document",
  "listing_delisted",
  /** Our own pre-send check stopped a listing (T-P3): nothing reached the marketplace. */
  "listing_invalid",
  "mapping_incomplete",
  "stock_price_failed",
  /** The discount shown on the channel was cut to its ten-day lowest price (T-P4); recorded, not rung. */
  "price_reference_capped",
  "order_import_failed",
  "oversold",
  "order_cancelled_after_pick",
  "ship_by_approaching",
  "claim_new",
  /** A claim the marketplace accepts by itself within hours (T-P8, Trendyol 48 h). */
  "claim_deadline",
  "fulfillment_push_failed",
  "credentials_invalid",
  "access_forbidden",
  "webhook_inactive",
  "rate_limited_long",
  "import_gap",
  "sync_stalled",
  /** New customer questions on the channel (T-P9): the bell, grouped; no issue row. */
  "question_new",
  /** The marketplace refused our answer after its review (T-P9). */
  "question_answer_rejected",
  /** A product import's item not made or waiting for the shop (adr/0092 Ek 2026-12-03). */
  "import_failed",
  /** A product import finished: the bell, once a run; no issue row. */
  "import_finished",
] as const
export type IssueTrigger = (typeof ISSUE_TRIGGERS)[number]

/**
 * The triggers e-mailed at once whatever the shop chose, unless e-mail is
 * off (standard §7 decision 4): an order that did not come in waits for
 * nobody.
 */
export const ALWAYS_INSTANT: ReadonlySet<IssueTrigger> = new Set([
  "order_import_failed",
  // Sold past the shelf: the shop must supply or cancel now (adr/0092 §11)
  "oversold",
])

export const ISSUE_SUBJECTS = [
  "listing",
  "order",
  "package",
  "account",
  "job",
  "question",
  // A product import's item (adr/0092 Ek 2026-12-03)
  "import",
] as const
export type IssueSubject = (typeof ISSUE_SUBJECTS)[number]

const HOUR_MS = 60 * 60 * 1000

/**
 * The group one alert stands for: a channel, a kind and the hour (standard
 * §3: "Trendyol rejected 3 products" is one alert, not three).
 */
export function issueGroupKey(
  channel: MarketplaceChannelName,
  market: string,
  trigger: IssueTrigger,
  at: Date
): string {
  const hour = new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS).toISOString().slice(0, 13)
  return `${channel}:${market}:${trigger}:${hour}`
}

/** "Pazaryeri sorunları" e-mail (standard §3, §7 decision 4). */
export const ISSUE_EMAIL_MODES = ["instant", "daily", "off"] as const
export type IssueEmailMode = (typeof ISSUE_EMAIL_MODES)[number]

/** When an alert's e-mail goes: now, in tomorrow's summary, or never. */
export function issueEmailTiming(
  mode: IssueEmailMode,
  trigger: IssueTrigger
): "now" | "digest" | "never" {
  if (mode === "off") {
    return "never"
  }
  return mode === "instant" || ALWAYS_INSTANT.has(trigger) ? "now" : "digest"
}

/**
 * The 401/403 threshold (standard §3, review #13): one refusal never stops
 * a channel, a marketplace's outage shows false ones. Five in a row, the
 * first at least fifteen minutes ago, suspend it. Fixed, not a setting.
 */
export const AUTH_FAILURES_TO_SUSPEND = 5
export const AUTH_FAILING_FOR_MS = 15 * 60 * 1000
/** How often a suspended channel's account is tried again. */
export const AUTH_RECHECK_MS = 30 * 60 * 1000

export interface AuthStreak {
  failures: number
  since: Date | null
}

/** The streak after one more refusal, and whether it suspends the channel now. */
export function nextAuthStreak(
  streak: AuthStreak,
  at: Date
): { streak: AuthStreak; suspend: boolean } {
  const next = { failures: streak.failures + 1, since: streak.since ?? at }
  return {
    streak: next,
    suspend:
      next.failures >= AUTH_FAILURES_TO_SUSPEND &&
      at.getTime() - next.since.getTime() >= AUTH_FAILING_FOR_MS,
  }
}

/** Whether a failure counts toward the threshold, and as which alert. */
export const authTriggerOf = (code: IssueCode): IssueTrigger | null =>
  code === "auth" ? "credentials_invalid" : code === "forbidden" ? "access_forbidden" : null
