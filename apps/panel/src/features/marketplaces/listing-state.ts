import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import type {
  ChannelStatus,
  ListingStatus,
  MarketplaceIssue,
  ProductListingState,
  SyncStatus,
} from "./listings-api"

/**
 * The one word a product × channel badge says (standard §3), the worst of
 * its variants' states first: a rejected variant is what the shop must
 * see, not the active ones beside it.
 */
const PRECEDENCE: readonly ListingStatus[] = [
  "rejected",
  "needs_document",
  "error",
  "delisted",
  "pending_batch",
  "pending_approval",
  "paused",
  "active",
  "draft",
]

export const LISTING_TONES: Readonly<Record<ListingStatus, StatusTone>> = {
  draft: "neutral",
  pending_batch: "info",
  pending_approval: "info",
  active: "success",
  rejected: "danger",
  needs_document: "warning",
  error: "danger",
  paused: "neutral",
  delisted: "warning",
}

/** The headline state of a product's listings; null when it has none on the channel. */
export function headlineStatus(
  state: ProductListingState | null | undefined
): ListingStatus | null {
  if (!state) {
    return null
  }
  return PRECEDENCE.find((status) => (state.statuses[status] ?? 0) > 0) ?? null
}

/** The badge's word and colour; "değişiklik var" and "pazaryerinde farklı" are said beside it. */
export function badgeOf(state: ProductListingState | null | undefined) {
  const status = headlineStatus(state)
  if (!state || !status) {
    return null
  }
  return {
    status,
    tone: LISTING_TONES[status],
    dirty: state.dirty,
    remoteDiffers: state.remote_differs,
    lastIssue: state.last_issue,
  }
}

/** A sync's colour (standard §3): red once stalled, amber after a failure newer than the last success. */
export function syncTone(sync: SyncStatus): StatusTone {
  if (sync.stalled) {
    return "danger"
  }
  const failed = sync.last_failure_at ? Date.parse(sync.last_failure_at) : null
  const worked = sync.last_success_at ? Date.parse(sync.last_success_at) : null
  if (failed !== null && (worked === null || failed > worked)) {
    return "warning"
  }
  return "neutral"
}

/** Whether sending can start: the channel is running and its account bound here. */
export const canSend = (status: ChannelStatus | undefined): boolean =>
  status?.state === "active" && status.bound !== "elsewhere"

/** Only a listing's open issue is sent again by hand; the other jobs retry on their own. */
export const isRetryable = (issue: MarketplaceIssue): boolean =>
  issue.subject_type === "listing" && issue.resolved_at === null

/** The kinds the issues hold, in the order first seen: the type filter's options. */
export const triggersOf = (issues: readonly MarketplaceIssue[]): string[] => [
  ...new Set(issues.map((issue) => issue.trigger_type)),
]

/** The issues of one kind, or all of them. */
export const issuesOfTrigger = (
  issues: readonly MarketplaceIssue[],
  trigger: string | null
): MarketplaceIssue[] =>
  trigger ? issues.filter((issue) => issue.trigger_type === trigger) : [...issues]

/** A page's products whose content changed since it was sent, or never sent yet (deferred). */
export const waitingIds = (
  rows: readonly { id: string; listing: ProductListingState | null }[]
): string[] =>
  rows
    .filter((row) => row.listing && (row.listing.dirty || (row.listing.statuses.draft ?? 0) > 0))
    .map((row) => row.id)

/** A push job's summary as its numbers; anything unread is 0. */
export function pushSummaryOf(summary: Record<string, unknown> | null | undefined) {
  const number = (key: string) => {
    const value = summary?.[key]
    return typeof value === "number" && Number.isFinite(value) ? value : 0
  }
  return {
    sent: number("sent"),
    matched: number("matched"),
    invalid: number("invalid"),
    unchanged: number("unchanged"),
    deferred: number("deferred"),
  }
}
