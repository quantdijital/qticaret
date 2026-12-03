import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { readInsights } from "../../../api/admin/dashboard/insights/read"
import { computeOverview } from "../../../api/admin/dashboard/overview/read"
import { readPendingCounts } from "../../../api/admin/dashboard/pending/read"
import { readDashboardTasks } from "../../../api/admin/dashboard/tasks/read"
import { LIFECYCLE_FIELDS, lifecycleOf, turkishDay } from "../../../lib/dashboard"
import type { LifecycleOrder, PeriodWindow } from "../../../lib/dashboard"
import { errorSummary, logger } from "../../../lib/logging"
import { currentInstance } from "../../../lib/marketplaces/gate"
import { DEFAULT_MARKET, MARKETPLACE_CHANNELS } from "../../../lib/marketplaces/types"
import type { SummaryFacts } from "../../../lib/messaging/summary/content"
import type { SummaryPeriod } from "../../../lib/messaging/summary/period"
import type { SummarySales } from "../../../lib/messaging/summary/types"
import { fromMedusaAmount } from "../../../lib/money"
import type { MedusaAmount } from "../../../lib/money"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type { ShippingSettings } from "../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { marketplaceOf } from "../../marketplace/catalog"
import { CHANNEL_NAMES } from "../../marketplace/issues"

/**
 * The shop's numbers for a summary e-mail, read once for every recipient
 * (instance-per-tenant: one shop): the period's sales as the dashboard
 * counts them, new customers, the dashboard's waiting counts and lists,
 * orders past their shipping time, open marketplace issues where a
 * channel is bound here, and the insights. Counts, lira and product names
 * only; no customer's details are read. A part that fails is left out.
 */

const DAY_MS = 24 * 60 * 60 * 1000
// Open orders read at most for the late ones, as the dashboard's tasks (docs/04)
const MAX_OPEN = 2000

const lira = (value: MedusaAmount | null | undefined): number =>
  value === null || value === undefined ? 0 : fromMedusaAmount(value, { allowRounding: true }) / 100

/** The day an order to ship must be older than to be late: the shop's longest handling, weekdays only. */
export function lateBefore(now: Date, handlingDays: number): Date {
  let at = now.getTime()
  let left = Math.max(1, handlingDays)
  while (left > 0) {
    at -= DAY_MS
    const weekday = new Date(at + 3 * 60 * 60 * 1000).getUTCDay()
    if (weekday !== 0 && weekday !== 6) {
      left -= 1
    }
  }
  return new Date(at)
}

const windowOf = (period: SummaryPeriod): PeriodWindow => ({
  key: "range",
  granularity: "day",
  from: period.from,
  to: period.to,
  previousFrom: period.previousFrom,
  previousTo: period.previousTo,
  buckets: period.days,
  bucketMs: DAY_MS,
})

async function salesOf(scope: MedusaContainer, period: SummaryPeriod): Promise<SummarySales> {
  const overview = await computeOverview(scope, windowOf(period), { products: 3, categories: 1 })
  const { totals } = overview
  return {
    orders: totals.orders.current,
    previous_orders: totals.orders.previous,
    revenue: lira(totals.sales.current),
    previous_revenue: lira(totals.sales.previous),
    average: lira(totals.average_order.current),
    previous_average: lira(totals.average_order.previous),
    top: overview.top_products.map((product) => ({
      title: product.title,
      units: product.units,
      revenue: lira(product.sales),
    })),
    days:
      period.kind === "weekly"
        ? overview.series.map((row) => ({
            day: turkishDay(new Date(row.bucket)),
            revenue: lira(row.sales),
          }))
        : [],
    other_currency_orders: overview.other_currencies.reduce((sum, row) => sum + row.orders, 0),
  }
}

async function newCustomersOf(scope: MedusaContainer, period: SummaryPeriod): Promise<number> {
  const [, count] = await scope
    .resolve(Modules.CUSTOMER)
    .listAndCountCustomers(
      { created_at: { $gte: period.from.toISOString(), $lt: period.to.toISOString() } },
      { select: ["id"], take: 1 }
    )
  return count
}

async function lateShipments(scope: MedusaContainer, before: Date): Promise<number> {
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", ...LIFECYCLE_FIELDS],
    filters: {
      status: ["pending", "requires_action"],
      is_draft_order: false,
      created_at: { $lt: before },
    },
    pagination: { skip: 0, take: MAX_OPEN },
  })
  return (data as LifecycleOrder[]).filter((order) => lifecycleOf(order) === "to_ship").length
}

async function marketplaceOpen(scope: MedusaContainer) {
  const marketplace = marketplaceOf(scope)
  const here = currentInstance()
  const rows: SummaryFacts["marketplace"] = []
  for (const channel of MARKETPLACE_CHANNELS) {
    // A channel bound elsewhere (a restored copy) is not this shop's to tell
    if ((await marketplace.gate(channel))?.bound_instance !== here) {
      continue
    }
    const [, count] = await marketplace.listAndCountMarketplaceIssues(
      { channel, market: DEFAULT_MARKET, resolved_at: null },
      { select: ["id"], take: 1 }
    )
    rows.push({ channel, name: CHANNEL_NAMES[channel], count })
  }
  return rows
}

/** Each part read on its own: one that fails is logged by name and left out. */
async function settle<T>(part: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch (error) {
    logger.warn({ event: "messaging.summary_part_failed", part, err: errorSummary(error) })
    return null
  }
}

export async function readSummaryFacts(
  scope: MedusaContainer,
  period: SummaryPeriod,
  now: Date = new Date()
): Promise<SummaryFacts> {
  const shipping = (await scope
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("shipping")) as unknown as ShippingSettings
  const before = lateBefore(now, shipping.handling_days_max)
  const [sales, customers, tasks, pending, late, marketplace, insights] = await Promise.all([
    settle("sales", () => salesOf(scope, period)),
    settle("customers", () => newCustomersOf(scope, period)),
    settle("tasks", () => readDashboardTasks(scope)),
    // Read as the owner reads them; each recipient's role filters them after
    settle("pending", () => readPendingCounts(scope, "owner")),
    settle("late", () => lateShipments(scope, before)),
    settle("marketplace", () => marketplaceOpen(scope)),
    settle("insights", () => readInsights(scope, () => true)),
  ])
  const pendingCount = (value: number | null | undefined) => value ?? undefined
  return {
    sales,
    new_customers: customers,
    counts: {
      out_of_stock: pendingCount(pending?.out_of_stock),
      low_stock: tasks?.low_stock,
      late_shipments: late ?? undefined,
      to_ship: tasks?.to_ship,
      open_returns: pendingCount(pending?.open_returns),
      pending_questions: pendingCount(pending?.pending_questions),
      pending_reviews: pendingCount(pending?.pending_reviews),
      unread_contact: pendingCount(pending?.unread_contact),
      failed_payments: tasks
        ? tasks.orphan_payments.refunding + tasks.orphan_payments.by_hand
        : undefined,
    },
    marketplace: marketplace ?? [],
    insights: insights?.insights ?? [],
    late_before: turkishDay(before),
    // Without these the mail would say "nothing waiting" for want of reading it
    incomplete: sales === null || pending === null || tasks === null,
  }
}
