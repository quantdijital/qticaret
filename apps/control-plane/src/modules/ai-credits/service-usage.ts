import type { Context } from "@medusajs/framework/types"
import { InjectManager, MedusaContext } from "@medusajs/framework/utils"
import type { AiCreditBucket, AiCreditEntryKind } from "./models/entry"
import { rowsOf } from "./sql"
import type { Executor } from "./sql"
import { ORDER_COLUMNS } from "./service-orders"
import type { AiCreditOrderRow } from "./service-orders"
import { AiCreditReads } from "./service-reads"

/** A month's bounds, `[from, to)`: the Istanbul month as instants. */
export interface UsageWindow {
  from: Date
  to: Date
}

/** The ledger's credits in a window, bucket by bucket (each a positive count). */
export interface LedgerSums {
  spent: { plan: number; purchased: number }
  givenBack: { plan: number; purchased: number }
  granted: { plan: number; purchased: number }
  adjusted: { plan: number; purchased: number }
  expired: { plan: number; purchased: number }
}

export interface UsageGroupRow {
  /** The task (by task), the service and model (by model) or the Istanbul day (by day). */
  key: string
  model: string | null
  operations: number
  released: number
  calls: number
  /** Credits of the operations not given back (charged or still open). */
  credits: number
  input_tokens: number
  output_tokens: number
  images: number
  estimated_cost_micros: number
}

/** A ledger row that is not a spend nor a give-back: a grant, a correction, an expiry. */
export interface CreditMoveRow {
  id: string
  kind: AiCreditEntryKind
  amount: number
  bucket: AiCreditBucket
  grant_ref: string | null
  note: string | null
  actor: string
  created_at: Date
}

/** One shop's month as the fleet view reads it (raw counts; the lib adds the rest). */
export interface FleetUsageRow {
  tenant_id: string
  operations: number
  ledger: LedgerSums
  estimated_cost_micros: number
  last_activity_at: Date | null
}

/** A shop's spend today and over the 30 days before, for the fleet's spike flag. */
export interface SpendPace {
  tenant_id: string
  today: number
  previous_30_days: number
}

/** The statement's credit moves at most (a month of hand corrections is far fewer). */
export const USAGE_MOVES_MAX = 500

/** The fleet view reads at most this many shops (the platform's whole fleet, many times over). */
export const FLEET_SHOPS_MAX = 10_000

const DAY_MS = 24 * 60 * 60 * 1000

const num = (value: string | number | null | undefined): number => Number(value ?? 0)

// Istanbul's day (a fixed UTC+3, lib/billing/days) of a row's instant
const ISTANBUL_DAY = `to_char((created_at AT TIME ZONE 'UTC') + interval '3 hours', 'YYYY-MM-DD')`

const LEDGER_SUMS = `
  COALESCE(-SUM(amount) FILTER (WHERE kind = 'spend' AND bucket = 'plan'), 0)::text AS spent_plan,
  COALESCE(-SUM(amount) FILTER (WHERE kind = 'spend' AND bucket = 'purchased'), 0)::text AS spent_purchased,
  COALESCE(SUM(amount) FILTER (WHERE kind = 'release' AND bucket = 'plan'), 0)::text AS back_plan,
  COALESCE(SUM(amount) FILTER (WHERE kind = 'release' AND bucket = 'purchased'), 0)::text AS back_purchased,
  COALESCE(SUM(amount) FILTER (WHERE kind LIKE 'grant_%' AND bucket = 'plan'), 0)::text AS granted_plan,
  COALESCE(SUM(amount) FILTER (WHERE kind LIKE 'grant_%' AND bucket = 'purchased'), 0)::text AS granted_purchased,
  COALESCE(SUM(amount) FILTER (WHERE kind = 'adjust' AND bucket = 'plan'), 0)::text AS adjusted_plan,
  COALESCE(SUM(amount) FILTER (WHERE kind = 'adjust' AND bucket = 'purchased'), 0)::text AS adjusted_purchased,
  COALESCE(-SUM(amount) FILTER (WHERE kind = 'expire' AND bucket = 'plan'), 0)::text AS expired_plan,
  COALESCE(-SUM(amount) FILTER (WHERE kind = 'expire' AND bucket = 'purchased'), 0)::text AS expired_purchased`

const LEDGER_SUM_NAMES = [
  "spent_plan",
  "spent_purchased",
  "back_plan",
  "back_purchased",
  "granted_plan",
  "granted_purchased",
  "adjusted_plan",
  "adjusted_purchased",
  "expired_plan",
  "expired_purchased",
] as const

type LedgerSumRow = Record<(typeof LEDGER_SUM_NAMES)[number], string>

// The ledger's sums as the fleet's join names them (a shop with operations alone has none)
const LEDGER_COLUMNS = LEDGER_SUM_NAMES.map((name) => `l.${name}`).join(", ")

const pair = (plan: string | undefined, purchased: string | undefined) => ({
  plan: num(plan),
  purchased: num(purchased),
})

export const ledgerSumsOf = (row: Partial<LedgerSumRow> | undefined): LedgerSums => ({
  spent: pair(row?.spent_plan, row?.spent_purchased),
  givenBack: pair(row?.back_plan, row?.back_purchased),
  granted: pair(row?.granted_plan, row?.granted_purchased),
  adjusted: pair(row?.adjusted_plan, row?.adjusted_purchased),
  expired: pair(row?.expired_plan, row?.expired_purchased),
})

const GROUP_SUMS = `
  count(*)::text AS operations,
  count(*) FILTER (WHERE status = 'released')::text AS released,
  COALESCE(SUM(calls), 0)::text AS calls,
  COALESCE(SUM(credits) FILTER (WHERE status <> 'released'), 0)::text AS credits,
  COALESCE(SUM(input_tokens), 0)::text AS input_tokens,
  COALESCE(SUM(output_tokens), 0)::text AS output_tokens,
  COALESCE(SUM(images), 0)::text AS images,
  COALESCE(SUM(estimated_cost_micros), 0)::text AS estimated_cost_micros`

type GroupRow = Record<keyof Omit<UsageGroupRow, "key" | "model">, string> & {
  key: string | null
  model: string | null
}

const groupOf = (row: GroupRow): UsageGroupRow => ({
  key: row.key ?? "",
  model: row.model,
  operations: num(row.operations),
  released: num(row.released),
  calls: num(row.calls),
  credits: num(row.credits),
  input_tokens: num(row.input_tokens),
  output_tokens: num(row.output_tokens),
  images: num(row.images),
  estimated_cost_micros: num(row.estimated_cost_micros),
})

/**
 * What a month of AI credits came to (docs/23, the owner's usage
 * statement): one shop's operations grouped by task, by service and model
 * and by day, its ledger's sums and moves, its paid requests, and the
 * same month for every shop at once. Reads only, each one SQL aggregate
 * over a bounded window.
 */
export class AiCreditUsage extends AiCreditReads {
  /** One shop's month: ledger sums, the three groupings, its moves and paid requests. */
  @InjectManager()
  async usageOf(
    tenantId: string,
    window: UsageWindow,
    @MedusaContext() sharedContext: Context = {}
  ) {
    const manager = sharedContext.manager as Executor
    const span = [tenantId, window.from, window.to]
    const OPS = `FROM ai_credit_operation
      WHERE tenant_id = ? AND created_at >= ? AND created_at < ? AND deleted_at IS NULL`
    const [ledger, byTask, byModel, byDay, moves, orders] = await Promise.all([
      rowsOf<LedgerSumRow>(
        manager,
        `SELECT ${LEDGER_SUMS} FROM ai_credit_entry
          WHERE tenant_id = ? AND created_at >= ? AND created_at < ? AND deleted_at IS NULL`,
        span
      ),
      rowsOf<GroupRow>(
        manager,
        `SELECT task AS key, NULL AS model, ${GROUP_SUMS} ${OPS} GROUP BY task ORDER BY task`,
        span
      ),
      rowsOf<GroupRow>(
        manager,
        `SELECT service AS key, model, ${GROUP_SUMS} ${OPS}
          GROUP BY service, model ORDER BY service NULLS LAST, model NULLS LAST`,
        span
      ),
      rowsOf<GroupRow>(
        manager,
        `SELECT ${ISTANBUL_DAY} AS key, NULL AS model, ${GROUP_SUMS} ${OPS} GROUP BY 1 ORDER BY 1`,
        span
      ),
      rowsOf<CreditMoveRow>(
        manager,
        `SELECT id, kind, amount, bucket, grant_ref, note, actor, created_at FROM ai_credit_entry
          WHERE tenant_id = ? AND created_at >= ? AND created_at < ? AND deleted_at IS NULL
            AND kind NOT IN ('spend', 'release')
          ORDER BY created_at, id LIMIT ${String(USAGE_MOVES_MAX)}`,
        span
      ),
      rowsOf<AiCreditOrderRow>(
        manager,
        `SELECT ${ORDER_COLUMNS} FROM ai_credit_order
          WHERE tenant_id = ? AND product = 'ai' AND status = 'paid'
            AND decided_at >= ? AND decided_at < ? AND deleted_at IS NULL
          ORDER BY decided_at, id LIMIT ${String(USAGE_MOVES_MAX)}`,
        span
      ),
    ])
    return {
      ledger: ledgerSumsOf(ledger[0]),
      byTask: byTask.map(groupOf),
      byModel: byModel.map(groupOf),
      byDay: byDay.map(groupOf),
      moves,
      orders,
    }
  }

  /** A shop's ledger summed before `at`, bucket by bucket: its balance at that instant. */
  @InjectManager()
  async ledgerBalanceAt(
    tenantId: string,
    at: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ plan: number; purchased: number }> {
    const [row] = await rowsOf<{ plan: string; purchased: string }>(
      sharedContext.manager as Executor,
      `SELECT COALESCE(SUM(amount) FILTER (WHERE bucket = 'plan'), 0)::text AS plan,
              COALESCE(SUM(amount) FILTER (WHERE bucket = 'purchased'), 0)::text AS purchased
         FROM ai_credit_entry WHERE tenant_id = ? AND created_at < ? AND deleted_at IS NULL`,
      [tenantId, at]
    )
    return pair(row?.plan, row?.purchased)
  }

  /** Every shop's month at once: one row per shop with a ledger row or an operation in it. */
  @InjectManager()
  async fleetUsageOf(
    window: UsageWindow,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<FleetUsageRow[]> {
    const rows = await rowsOf<
      LedgerSumRow & {
        tenant_id: string
        operations: string | null
        estimated_cost_micros: string | null
        last_activity_at: Date | null
      }
    >(
      sharedContext.manager as Executor,
      `WITH ledger AS (
         SELECT tenant_id, ${LEDGER_SUMS} FROM ai_credit_entry
          WHERE created_at >= ? AND created_at < ? AND deleted_at IS NULL GROUP BY tenant_id
       ), ops AS (
         SELECT tenant_id, count(*)::text AS operations,
                COALESCE(SUM(estimated_cost_micros), 0)::text AS estimated_cost_micros,
                max(created_at) AS last_activity_at
           FROM ai_credit_operation
          WHERE created_at >= ? AND created_at < ? AND deleted_at IS NULL GROUP BY tenant_id
       )
       SELECT COALESCE(l.tenant_id, o.tenant_id) AS tenant_id, ${LEDGER_COLUMNS},
              o.operations, o.estimated_cost_micros, o.last_activity_at
         FROM ledger l FULL OUTER JOIN ops o ON o.tenant_id = l.tenant_id
        LIMIT ${String(FLEET_SHOPS_MAX)}`,
      [window.from, window.to, window.from, window.to]
    )
    return rows.map((row) => ({
      tenant_id: row.tenant_id,
      operations: num(row.operations),
      ledger: ledgerSumsOf(row),
      estimated_cost_micros: num(row.estimated_cost_micros),
      last_activity_at: row.last_activity_at,
    }))
  }

  /**
   * Every shop's spend (net of give-backs) since `dayStart` and over the 30
   * days before it: a day far above its month's pace is worth a look.
   */
  @InjectManager()
  async spendPaceOf(
    dayStart: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<SpendPace[]> {
    const rows = await rowsOf<{ tenant_id: string; today: string; previous: string }>(
      sharedContext.manager as Executor,
      `SELECT tenant_id,
              COALESCE(-SUM(amount) FILTER (WHERE created_at >= ?), 0)::text AS today,
              COALESCE(-SUM(amount) FILTER (WHERE created_at < ?), 0)::text AS previous
         FROM ai_credit_entry
        WHERE kind IN ('spend', 'release') AND deleted_at IS NULL
          AND created_at >= ?
        GROUP BY tenant_id`,
      [dayStart, dayStart, new Date(dayStart.getTime() - 30 * DAY_MS)]
    )
    return rows.map((row) => ({
      tenant_id: row.tenant_id,
      today: num(row.today),
      previous_30_days: num(row.previous),
    }))
  }

  /** Every shop's wallet as it is (not made current), for the fleet's balances. */
  @InjectManager()
  async walletsAsIs(@MedusaContext() sharedContext: Context = {}) {
    return await rowsOf<{
      tenant_id: string
      plan_balance: number
      plan_period: string | null
      purchased_balance: number
      purchased_expires_at: Date | null
    }>(
      sharedContext.manager as Executor,
      `SELECT tenant_id, plan_balance, plan_period, purchased_balance, purchased_expires_at
         FROM ai_credit_wallet WHERE deleted_at IS NULL LIMIT ${String(FLEET_SHOPS_MAX)}`,
      []
    )
  }
}
