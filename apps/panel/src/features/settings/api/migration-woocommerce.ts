import { z } from "zod"
import type { MigrationMode } from "@/features/settings/api/migration"
import type { RunKindName } from "@/features/settings/api/migration-overview"

/**
 * A WooCommerce site connected with a read-only REST key as a migration
 * source (adr/0042): its customers, guest buyers and old orders. What the
 * panel checks before saving the key, the request a run sends, and the
 * parts of a run's summary only this source has.
 */

export const WOOCOMMERCE_PROVIDER = "woocommerce"

/** The account's one setting: the site's address as the server stored it. */
export interface WooCommerceSettings {
  site_url: string
}

// WooCommerce's own key forms (the server's `CONSUMER_KEY`, `CONSUMER_SECRET`)
const CONSUMER_KEY = /^ck_[A-Za-z0-9]{20,64}$/
const CONSUMER_SECRET = /^cs_[A-Za-z0-9]{20,64}$/

export interface WooConnectionValues {
  siteUrl: string
  consumerKey: string
  consumerSecret: string
}

const W = "settings.migration.woocommerce.errors"

/**
 * What keeps the connection from being saved, by field, as i18n keys:
 * the address https (the server stores its origin and sub-path, and
 * refuses a private one), the key and secret in WooCommerce's forms.
 */
export function connectionProblems(
  values: WooConnectionValues
): Partial<Record<keyof WooConnectionValues, string>> {
  const problems: Partial<Record<keyof WooConnectionValues, string>> = {}
  const site = values.siteUrl.trim()
  let url: URL | null = null
  try {
    url = new URL(site)
  } catch {
    url = null
  }
  if (!url || url.protocol !== "https:" || url.username !== "" || url.password !== "") {
    problems.siteUrl = `${W}.siteUrl`
  }
  if (!CONSUMER_KEY.test(values.consumerKey.trim())) {
    problems.consumerKey = `${W}.consumerKey`
  }
  if (!CONSUMER_SECRET.test(values.consumerSecret.trim())) {
    problems.consumerSecret = `${W}.consumerSecret`
  }
  return problems
}

/** What the owner asks a run to bring: the customers alone, or with their orders. */
export type WooBring = "customer" | "both"

export const kindsOfBring = (bring: WooBring): RunKindName[] =>
  bring === "customer" ? ["customer"] : ["customer", "order"]

/** `POST /admin/migrations/woocommerce`'s body (strict on the server: nothing else). */
export function wooRunBody(
  mode: MigrationMode,
  kinds: readonly RunKindName[] | undefined,
  since: string | undefined
): { mode: MigrationMode; kinds?: ("customer" | "order")[]; since?: string } {
  const own = (kinds ?? []).filter(
    (kind): kind is "customer" | "order" => kind === "customer" || kind === "order"
  )
  return {
    mode,
    ...(own.length > 0 ? { kinds: own } : {}),
    ...(since ? { since } : {}),
  }
}

/** What a WooCommerce run read and did not move, in the order the panel lists them. */
export const WOO_NOT_MOVED_KINDS = [
  "coupons",
  "staff_accounts",
  "foreign_addresses",
  "subscription_lines",
  "booking_lines",
  "downloadable_lines",
  "virtual_lines",
  "unknown_meta_orders",
  "trimmed_orders",
  "refused_orders",
  "unreadable_customers",
] as const
export type WooNotMovedKind = (typeof WOO_NOT_MOVED_KINDS)[number]

const count = z.number().int().min(0)
const reportSchema = z.object({
  woocommerce: z.object({
    not_moved: z.partialRecord(z.enum(WOO_NOT_MOVED_KINDS), count).catch({}),
    guests: count.catch(0),
    orders_after: z.string().nullable().catch(null),
    since: z.string().nullable().catch(null),
    paused: z.object({ code: z.string(), message: z.string() }).nullable().catch(null),
  }),
  problems_omitted: count.optional().catch(undefined),
})

export interface WooReport {
  notMoved: Partial<Record<WooNotMovedKind, number>>
  guests: number
  ordersAfter: string | null
  since: string | null
  paused: { code: string; message: string } | null
  /** Problem rows beyond what the summary keeps (all are in the report). */
  problemsOmitted: number
}

/** A run's WooCommerce block, when the summary has one; anything else reads as null. */
export function wooReportOf(summary: unknown): WooReport | null {
  const parsed = reportSchema.safeParse(summary).data
  if (!parsed) {
    return null
  }
  const own = parsed.woocommerce
  return {
    notMoved: own.not_moved,
    guests: own.guests,
    ordersAfter: own.orders_after,
    since: own.since,
    paused: own.paused,
    problemsOmitted: parsed.problems_omitted ?? 0,
  }
}

/** The kinds that did not move with a count above zero. */
export const notMovedOf = (report: WooReport): [WooNotMovedKind, number][] =>
  WOO_NOT_MOVED_KINDS.flatMap((kind) => {
    const value = report.notMoved[kind] ?? 0
    return value > 0 ? [[kind, value] as [WooNotMovedKind, number]] : []
  })
