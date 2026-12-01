import type { MedusaContainer } from "@medusajs/framework/types"
import { currentInstance } from "../../lib/marketplaces/gate"
import type { IssueSubject, IssueTrigger } from "../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueRow } from "../../modules/marketplace/sql-core"
import { marketplaceOf } from "./catalog"

type Container = Pick<MedusaContainer, "resolve">

/** "Stalled": no success in three of its intervals (standard §3 `sync_stalled`). */
export const STALLED_INTERVALS = 3

export interface SyncStatus {
  kind: string
  last_started_at: Date | null
  last_success_at: Date | null
  last_failure_at: Date | null
  last_error: string | null
  /** Minutes since the last success; null when none yet. */
  age_minutes: number | null
  stalled: boolean
}

export interface ChannelStatus {
  state: string
  /** Where the account is bound: this instance, another (a copy), or not yet (adr/0092 §10). */
  bound: "here" | "elsewhere" | "none"
  syncs: SyncStatus[]
  open_issues: number
}

export function syncStatusOf(
  row: {
    kind: string
    interval_minutes: number
    last_started_at: Date | string | null
    last_success_at: Date | string | null
    last_failure_at: Date | string | null
    last_error: string | null
  },
  now: Date
): SyncStatus {
  const date = (value: Date | string | null) => (value === null ? null : new Date(value))
  const success = date(row.last_success_at)
  const age = success === null ? null : Math.floor((now.getTime() - success.getTime()) / 60_000)
  const since = success ?? date(row.last_started_at)
  return {
    kind: row.kind,
    last_started_at: date(row.last_started_at),
    last_success_at: success,
    last_failure_at: date(row.last_failure_at),
    last_error: row.last_error,
    age_minutes: age,
    stalled:
      since !== null &&
      now.getTime() - since.getTime() > STALLED_INTERVALS * row.interval_minutes * 60_000,
  }
}

/** The "Son eşitleme" line and the channel's state, for every tab's head (standard §3). */
export async function readStatus(
  container: Container,
  channel: MarketplaceChannelName,
  now: Date = new Date()
): Promise<ChannelStatus> {
  const marketplace = marketplaceOf(container)
  const [gate, runs, [, open]] = await Promise.all([
    marketplace.gate(channel),
    marketplace.listMarketplaceSyncRuns(
      { channel, market: DEFAULT_MARKET },
      { order: { kind: "ASC" } }
    ),
    marketplace.listAndCountMarketplaceIssues(
      { channel, market: DEFAULT_MARKET, resolved_at: null },
      { take: 1, select: ["id"] }
    ),
  ])
  const bound = gate?.bound_instance ?? null
  return {
    state: gate?.state ?? "active",
    bound: bound === null ? "none" : bound === currentInstance() ? "here" : "elsewhere",
    syncs: runs.map((run) => syncStatusOf(run, now)),
    open_issues: open,
  }
}

const ISSUE_SELECT = [
  "id",
  "subject_type",
  "subject_id",
  "code",
  "trigger_type",
  "remote_code",
  "text",
  "field",
  "transient",
  "attempts",
  "first_seen_at",
  "last_seen_at",
  "resolved_at",
] as const

export interface IssuesQuery {
  status: "open" | "resolved" | "all"
  trigger?: IssueTrigger | undefined
  subject_type?: IssueSubject | undefined
  limit: number
  offset: number
}

/** A listed issue; a listing's carries its product, which the panel's "Düzelt" opens. */
export type ListedIssue = Omit<IssueRow, "channel" | "market"> & { product_id: string | null }

const RESOLVED: Readonly<Record<IssuesQuery["status"], Record<string, unknown>>> = {
  open: { resolved_at: null },
  resolved: { resolved_at: { $ne: null } },
  all: {},
}

/** The Issues tab: open ones by default, the latest seen first, narrowed by kind and subject. */
export async function listIssues(
  container: Container,
  channel: MarketplaceChannelName,
  query: IssuesQuery
): Promise<{ issues: ListedIssue[]; count: number }> {
  const marketplace = marketplaceOf(container)
  const [found, count] = await marketplace.listAndCountMarketplaceIssues(
    {
      channel,
      market: DEFAULT_MARKET,
      ...RESOLVED[query.status],
      ...(query.trigger ? { trigger_type: query.trigger } : {}),
      ...(query.subject_type ? { subject_type: query.subject_type } : {}),
    },
    {
      select: [...ISSUE_SELECT],
      order: { last_seen_at: "DESC" },
      take: query.limit,
      skip: query.offset,
    }
  )
  const rows = found as unknown as Omit<IssueRow, "channel" | "market">[]
  // A listing's issue names its variant; the product is read from our own listings
  const variants = [
    ...new Set(rows.filter((row) => row.subject_type === "listing").map((row) => row.subject_id)),
  ]
  const products = new Map<string, string>()
  if (variants.length > 0) {
    const listings = await marketplace.listMarketplaceListings(
      { channel, market: DEFAULT_MARKET, variant_id: variants },
      { select: ["variant_id", "product_id"] }
    )
    for (const listing of listings) {
      products.set(listing.variant_id, listing.product_id)
    }
  }
  return {
    issues: rows.map((row) => ({
      ...row,
      product_id: row.subject_type === "listing" ? (products.get(row.subject_id) ?? null) : null,
    })),
    count,
  }
}
