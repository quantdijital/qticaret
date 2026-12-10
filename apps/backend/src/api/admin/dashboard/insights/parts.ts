import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { periodWindow, turkishDay } from "../../../../lib/dashboard"
import type { PeriodWindow } from "../../../../lib/dashboard"
import { digestOrders, sourceWeeks, topVariants } from "../../../../lib/insights/digest"
import type { DigestOrder, OrderDigest } from "../../../../lib/insights/digest"
import {
  COVER_TOP_VARIANTS,
  RETURN_NORM_WEEKS,
  ZERO_TERMS_SHOWN,
} from "../../../../lib/insights/thresholds"
import type { InsightInput, InsightPart, VariantCover } from "../../../../lib/insights/types"
import { RETURN_REQUESTS_MODULE } from "../../../../modules/return-requests"
import type ReturnRequestsModuleService from "../../../../modules/return-requests/service"
import { COUNTED_RETURN_STATUSES } from "../../../../modules/return-requests/states"
import { SEARCH_TERMS_MODULE } from "../../../../modules/search-terms"
import type SearchTermsModuleService from "../../../../modules/search-terms/service"
import { TRAFFIC_SOURCES_MODULE } from "../../../../modules/traffic-sources"
import type TrafficSourcesModuleService from "../../../../modules/traffic-sources/service"
import { BUYER_BATCH, boughtBefore } from "../../reports/customers/read"
import { readStockReport } from "../../reports/stock/read"
import { ordersBetween } from "../orders"

/**
 * What each insight part reads (lib/insights): the two weeks' orders once,
 * then only what a part needs beside them. Counts and amounts only; the
 * buyers' ids are counted, never answered.
 */

// Two weeks of orders read at most; past this the weeks count the first ones
const MAX_DIGEST_ORDERS = 20_000
const DAY_MS = 24 * 60 * 60 * 1000

/** Statuses and amounts, the cart for its traffic source, the buyer's id to count them. */
const DIGEST_FIELDS = [
  "id",
  "created_at",
  "status",
  "currency_code",
  "total",
  "customer_id",
  "cart.id",
  "items.product_id",
  "items.product_title",
  "items.variant_id",
  "items.quantity",
  "items.total",
  "payment_collections.payments.provider_id",
]

export interface Weeks {
  window: PeriodWindow
  digest: OrderDigest
}

/** The last 7 days against the 7 before, as the dashboard's "7d", summed. */
export async function readWeeks(scope: MedusaContainer, now: Date = new Date()): Promise<Weeks> {
  const window = periodWindow("7d", now)
  const page = await ordersBetween<DigestOrder>(
    scope,
    DIGEST_FIELDS,
    window.previousFrom,
    window.to,
    MAX_DIGEST_ORDERS
  )
  return { window, digest: digestOrders(page.rows, window.from) }
}

interface VariantRow {
  id: string
  title: string | null
  manage_inventory?: boolean | null
  inventory_items?:
    | ({
        inventory?: {
          location_levels?:
            ({ stocked_quantity?: unknown; reserved_quantity?: unknown } | null)[] | null
        } | null
      } | null)[]
    | null
}

/** The best sellers with what is sellable of each now (stock kept by the shop only). */
async function coverOf(scope: MedusaContainer, digest: OrderDigest): Promise<VariantCover[]> {
  const top = topVariants(digest.variants, COVER_TOP_VARIANTS)
  if (top.length === 0) {
    return []
  }
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: [
      "id",
      "title",
      "manage_inventory",
      "inventory_items.inventory.location_levels.stocked_quantity",
      "inventory_items.inventory.location_levels.reserved_quantity",
    ],
    filters: { id: top.map((variant) => variant.variant_id) },
  })
  const rows = new Map((data as unknown as VariantRow[]).map((row) => [row.id, row]))
  return top.flatMap((variant) => {
    const row = rows.get(variant.variant_id)
    const item = (row?.inventory_items ?? []).find((entry) => entry?.inventory)
    if (!row?.manage_inventory || !item?.inventory) {
      return []
    }
    const available = (item.inventory.location_levels ?? []).reduce(
      // A level's quantities may come back as big-number values
      (sum, level) =>
        sum + Number(level?.stocked_quantity ?? 0) - Number(level?.reserved_quantity ?? 0),
      0
    )
    return [
      {
        product_id: variant.product_id,
        title: variant.title,
        variant_title: row.title,
        available,
        sold: variant.units,
      },
    ]
  })
}

/** Return requests opened in the last week and in the norm's weeks, with those weeks' orders. */
async function returnsOf(scope: MedusaContainer, { window, digest }: Weeks) {
  const service = scope.resolve<ReturnRequestsModuleService>(RETURN_REQUESTS_MODULE)
  const normFrom = new Date(window.from.getTime() - RETURN_NORM_WEEKS * 7 * DAY_MS)
  const opened = async (from: Date, to: Date) => {
    const [, count] = await service.listAndCountReturnRequests(
      { status: [...COUNTED_RETURN_STATUSES], created_at: { $gte: from, $lt: to } },
      { select: ["id"], take: 1 }
    )
    return count
  }
  const [current, norm, normOrders] = await Promise.all([
    opened(window.from, window.to),
    opened(normFrom, window.from),
    ordersBetween(scope, ["id"], normFrom, window.from, 1),
  ])
  return {
    current: { requests: current, orders: digest.week_orders },
    norm: { requests: norm, orders: normOrders.count },
  }
}

/** The week's searches, those that found nothing, and the terms most behind them. */
async function searchOf(scope: MedusaContainer, { window }: Weeks) {
  const terms = scope.resolve<SearchTermsModuleService>(SEARCH_TERMS_MODULE)
  const from = turkishDay(window.from)
  const to = turkishDay(new Date(window.to.getTime() - 1))
  const [totals, zero] = await Promise.all([
    terms.totals(from, to),
    terms.ranked(from, to, { limit: ZERO_TERMS_SHOWN, zeroOnly: true }),
  ])
  return {
    searches: totals.searches,
    zero_results: totals.zero_results,
    terms: zero.map((row) => ({ term: row.term, zero_results: row.zero_results })),
  }
}

/** The stock report's idle totals over its own period (30 days). */
async function idleOf(scope: MedusaContainer) {
  const report = await readStockReport(scope, { period: "30d" })
  return {
    value: Number(report.totals.value),
    idle_value: Number(report.totals.idle_value),
    idle_items: report.totals.idle_items,
    idle_days: report.idle_days,
  }
}

/** Buyers of each week and how many had bought before it began. */
async function buyersOf(scope: MedusaContainer, { window, digest }: Weeks) {
  const [current, previous] = await Promise.all([
    boughtBefore(scope, digest.buyers.current, window.from),
    boughtBefore(scope, digest.buyers.previous, window.previousFrom),
  ])
  return {
    current: { buyers: digest.buyers.current.length, returning: current.size },
    previous: { buyers: digest.buyers.previous.length, returning: previous.size },
  }
}

/** The carts' traffic sources, asked a batch at a time like the buyers (no 20,000-id `IN`). */
export async function cartSources(
  scope: MedusaContainer,
  cartIds: readonly string[]
): Promise<Map<string, string>> {
  const service = scope.resolve<TrafficSourcesModuleService>(TRAFFIC_SOURCES_MODULE)
  const found = new Map<string, string>()
  for (let start = 0; start < cartIds.length; start += BUYER_BATCH) {
    const batch = await service.sourcesOf(cartIds.slice(start, start + BUYER_BATCH))
    for (const [cartId, source] of batch) {
      found.set(cartId, source)
    }
  }
  return found
}

type Loader<P extends InsightPart> = (
  scope: MedusaContainer,
  weeks: Weeks
) => Promise<NonNullable<InsightInput[P]>>

/** How each part is read, from the weeks already summed. */
export const PART_LOADERS: { [P in InsightPart]: Loader<P> } = {
  sales: (_scope, { digest }) =>
    Promise.resolve({
      current: digest.current,
      previous: digest.previous,
      products: digest.products,
    }),
  cover: (scope, { digest }) => coverOf(scope, digest),
  idle: (scope) => idleOf(scope),
  returns: returnsOf,
  search: searchOf,
  payments: (_scope, { digest }) => Promise.resolve(digest.payments),
  sources: async (scope, { digest }) =>
    sourceWeeks(
      digest.carts,
      await cartSources(scope, [...digest.carts.current, ...digest.carts.previous])
    ),
  buyers: buyersOf,
}
