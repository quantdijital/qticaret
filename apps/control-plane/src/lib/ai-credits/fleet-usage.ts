import type { MedusaContainer } from "@medusajs/framework/types"
import { FLEET_SHOPS_MAX } from "../../modules/ai-credits/service-usage"
import type { FleetUsageRow } from "../../modules/ai-credits/service"
import { aiCreditsIn, tenantsIn } from "../../workflows/modules"
import { istanbulDay } from "../billing/days"
import { monthlyGrantsOf } from "./grants-bulk"
import { aiCreditSettingsOf } from "./platform-settings"
import {
  allowanceFor,
  balanceNowOf,
  spikeOf,
  usagePeriodOf,
  usedRatio,
  valued,
  wouldBeInvoice,
} from "./usage-math"

type Container = Pick<MedusaContainer, "resolve">

export const FLEET_USAGE_SORTS = [
  "credits",
  "cost",
  "margin",
  "balance",
  "used_ratio",
  "last_activity",
  "name",
] as const
export type FleetUsageSort = (typeof FLEET_USAGE_SORTS)[number]

export const FLEET_USAGE_FILTERS = ["over_80", "zero_balance", "spike"] as const
export type FleetUsageFilter = (typeof FLEET_USAGE_FILTERS)[number]

/** A share of the month's grant past which a shop is worth a call (the plans' own warning line). */
export const OVER_ALLOWANCE_RATIO = 0.8

export interface FleetUsageQuery {
  period?: string | undefined
  sort: FleetUsageSort
  order: "asc" | "desc"
  filter?: FleetUsageFilter | undefined
  limit: number
  offset: number
}

const EMPTY_LEDGER: FleetUsageRow["ledger"] = {
  spent: { plan: 0, purchased: 0 },
  givenBack: { plan: 0, purchased: 0 },
  granted: { plan: 0, purchased: 0 },
  adjusted: { plan: 0, purchased: 0 },
  expired: { plan: 0, purchased: 0 },
}

export type FleetUsageShop = ReturnType<typeof shopRow>

function shopRow(
  shop: { id: string; name: string; shop_no: string; status: string },
  usage: FleetUsageRow | undefined,
  facts: {
    grantNow: number
    current: boolean
    value: number
    balance: { plan: number; purchased: number; total: number }
    pace: { today: number; previous_30_days: number } | undefined
  }
) {
  const ledger = usage?.ledger ?? EMPTY_LEDGER
  const planUsed = ledger.spent.plan - ledger.givenBack.plan
  const used = planUsed + ledger.spent.purchased - ledger.givenBack.purchased
  const cost = usage?.estimated_cost_micros ?? 0
  const allowance = allowanceFor(ledger.granted.plan, facts.grantNow, facts.current)
  const ratio = usedRatio(planUsed, allowance)
  const spike = spikeOf(facts.pace?.today ?? 0, facts.pace?.previous_30_days ?? 0)
  return {
    tenant_id: shop.id,
    name: shop.name,
    shop_no: shop.shop_no,
    status: shop.status,
    operations: usage?.operations ?? 0,
    credits_charged: used,
    estimated_cost_micros: cost,
    ...valued(used, cost, facts.value),
    balance_now: facts.balance,
    allowance,
    allowance_used: planUsed,
    used_ratio: ratio,
    purchased_in_period: ledger.granted.purchased,
    last_activity_at: usage?.last_activity_at ?? null,
    over_80: ratio !== null && ratio >= OVER_ALLOWANCE_RATIO,
    zero_balance: facts.balance.total === 0,
    spike,
    would_be_invoice: wouldBeInvoice(used, allowance, facts.value),
  }
}

const SORT_KEY: Record<FleetUsageSort, (row: FleetUsageShop) => number | string> = {
  credits: (row) => row.credits_charged,
  cost: (row) => row.estimated_cost_micros,
  margin: (row) => row.margin_micros,
  balance: (row) => row.balance_now.total,
  used_ratio: (row) => row.used_ratio ?? -1,
  last_activity: (row) => (row.last_activity_at ? new Date(row.last_activity_at).getTime() : 0),
  name: (row) => row.name.toLocaleLowerCase("tr"),
}

/** Rows ordered by `sort`, ties by name then id so a page never moves between reads. */
export function sortedRows(rows: FleetUsageShop[], sort: FleetUsageSort, order: "asc" | "desc") {
  const key = SORT_KEY[sort]
  const sign = order === "asc" ? 1 : -1
  return [...rows].sort((a, b) => {
    const [x, y] = [key(a), key(b)]
    const by = x < y ? -1 : x > y ? 1 : 0
    return by !== 0
      ? by * sign
      : a.name.localeCompare(b.name, "tr") || a.tenant_id.localeCompare(b.tenant_id)
  })
}

/** The platform's month: what every shop's credits came to, their cost and the margin. */
export function fleetTotals(rows: readonly FleetUsageShop[]) {
  const add = (pick: (row: FleetUsageShop) => number) => rows.reduce((t, row) => t + pick(row), 0)
  return {
    shops: rows.length,
    active_shops: rows.filter((row) => row.operations > 0).length,
    operations: add((row) => row.operations),
    credits_charged: add((row) => row.credits_charged),
    estimated_cost_micros: add((row) => row.estimated_cost_micros),
    sale_value_micros: add((row) => row.sale_value_micros),
    margin_micros: add((row) => row.margin_micros),
    purchased_in_period: add((row) => row.purchased_in_period),
    would_be_invoice_micros: add((row) => row.would_be_invoice.value_micros),
  }
}

/**
 * Every shop's AI credits for one Istanbul month (docs/23, the owner's
 * fleet view): one row per shop that is not closed (a closed one only
 * when it used credits that month), with what it was charged, the
 * providers' estimated cost and the margin at the credit's value, its
 * balance now, its month's grant and the share used, top-ups bought,
 * its last operation, and a spike flag (today over five times its 30
 * days' daily average). The totals are the platform's, before any filter.
 */
export async function fleetUsageOf(container: Container, query: FleetUsageQuery, now: Date) {
  const window = usagePeriodOf(query.period, now)
  const credits = aiCreditsIn(container)
  const dayStart = new Date(`${istanbulDay(now)}T00:00:00+03:00`)
  const [shops, usage, wallets, pace, grants, settings] = await Promise.all([
    tenantsIn(container).listTenants(
      {},
      { select: ["id", "name", "shop_no", "status"], order: { id: "ASC" }, take: FLEET_SHOPS_MAX }
    ) as Promise<{ id: string; name: string; shop_no: string; status: string }[]>,
    credits.fleetUsageOf(window),
    credits.walletsAsIs(),
    credits.spendPaceOf(dayStart),
    monthlyGrantsOf(container, now),
    aiCreditSettingsOf(container),
  ])
  const usageOf = new Map(usage.map((row) => [row.tenant_id, row]))
  const walletOf = new Map(wallets.map((row) => [row.tenant_id, row]))
  const paceOf = new Map(pace.map((row) => [row.tenant_id, row]))
  const rows = shops
    .filter((shop) => shop.status !== "closed" || usageOf.has(shop.id))
    .map((shop) => {
      const grantNow = grants.get(shop.id) ?? 0
      return shopRow(shop, usageOf.get(shop.id), {
        grantNow,
        current: window.current,
        value: settings.creditValueMicros,
        balance: balanceNowOf(walletOf.get(shop.id), grantNow, now),
        pace: paceOf.get(shop.id),
      })
    })
  const kept = query.filter ? rows.filter((row) => keeps(row, query.filter)) : rows
  const ordered = sortedRows(kept, query.sort, query.order)
  return {
    period: window.period,
    from: window.from,
    to: window.to,
    current: window.current,
    credit_value_micros: settings.creditValueMicros,
    totals: fleetTotals(rows),
    shops: ordered.slice(query.offset, query.offset + query.limit),
    count: ordered.length,
  }
}

function keeps(row: FleetUsageShop, filter: FleetUsageFilter | undefined): boolean {
  switch (filter) {
    case "over_80":
      return row.over_80
    case "zero_balance":
      return row.zero_balance
    case "spike":
      return row.spike.flagged
    case undefined:
      return true
  }
}
