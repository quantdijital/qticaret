import type { MedusaContainer } from "@medusajs/framework/types"
import type {
  AiCreditOrderRow,
  CreditMoveRow,
  UsageGroupRow,
} from "../../modules/ai-credits/service"
import { aiCreditsIn } from "../../workflows/modules"
import { aiCreditSettingsOf } from "./platform-settings"
import { monthlyGrantOf } from "./rollover"
import { allowanceFor, usagePeriodOf, usedRatio, valued, wouldBeInvoice } from "./usage-math"
import type { UsagePeriod } from "./usage-math"

type Container = Pick<MedusaContainer, "resolve">

const both = (pair: { plan: number; purchased: number }) => ({
  ...pair,
  total: pair.plan + pair.purchased,
})

const sum = (rows: readonly UsageGroupRow[], field: keyof Omit<UsageGroupRow, "key" | "model">) =>
  rows.reduce((total, row) => total + row[field], 0)

/** A paid request as the statement lists it: what was bought, for how much, who marked it paid. */
const purchaseOf = (order: AiCreditOrderRow) => ({
  id: order.id,
  pack_name: order.pack_name,
  credits: order.credits,
  /** Kuruş, in `currency` (TRY). */
  amount: order.amount,
  currency: order.currency,
  method: order.method,
  reference: order.reference,
  decided_by: order.decided_by,
  decided_at: order.decided_at,
})

const moveOf = (move: CreditMoveRow) => ({
  id: move.id,
  kind: move.kind,
  amount: move.amount,
  bucket: move.bucket,
  grant_ref: move.grant_ref,
  note: move.note,
  actor: move.actor,
  created_at: move.created_at,
})

/**
 * One shop's AI credits for one Istanbul month (docs/23, the owner's
 * statement): its operations by task (with the platform's margin at the
 * credit's value), by service and model, by day; the ledger's credits
 * taken and given back per bucket; the paid top-ups and every grant,
 * correction and expiry with who made it; its balance at the month's
 * first instant and at its last (now, for the current month). Credits of
 * an operation given back count as given back, not as charged. Money:
 * millionths of a US dollar; a request's `amount`: kuruş.
 */
export async function usageStatementOf(
  container: Container,
  tenantId: string,
  asked: string | undefined,
  now: Date
) {
  const window: UsagePeriod = usagePeriodOf(asked, now)
  const credits = aiCreditsIn(container)
  // The ledger before the month's end; for the current month, everything written until now
  const closingAt = window.current ? new Date(now.getTime() + 1) : window.to
  const [usage, opening, closing, settings, grantNow] = await Promise.all([
    credits.usageOf(tenantId, window),
    credits.ledgerBalanceAt(tenantId, window.from),
    credits.ledgerBalanceAt(tenantId, closingAt),
    aiCreditSettingsOf(container),
    monthlyGrantOf(container, tenantId, now),
  ])
  const value = settings.creditValueMicros
  const { ledger } = usage
  const net = {
    plan: ledger.spent.plan - ledger.givenBack.plan,
    purchased: ledger.spent.purchased - ledger.givenBack.purchased,
  }
  const cost = sum(usage.byTask, "estimated_cost_micros")
  const allowance = allowanceFor(ledger.granted.plan, grantNow, window.current)
  return {
    period: window.period,
    from: window.from,
    to: window.to,
    current: window.current,
    credit_value_micros: value,
    totals: {
      operations: sum(usage.byTask, "operations"),
      released_operations: sum(usage.byTask, "released"),
      calls: sum(usage.byTask, "calls"),
      credits_charged: both(ledger.spent),
      credits_given_back: both(ledger.givenBack),
      credits_net: both(net),
      estimated_cost_micros: cost,
      ...valued(net.plan + net.purchased, cost, value),
      /** The bought credits spent, at the credit's value: the part a shop paid for. */
      purchased_value_micros: net.purchased * value,
    },
    allowance: {
      monthly_grant_now: grantNow,
      granted_in_period: ledger.granted.plan,
      allowance,
      used: net.plan,
      used_ratio: usedRatio(net.plan, allowance),
    },
    would_be_invoice: wouldBeInvoice(net.plan + net.purchased, allowance, value),
    by_task: usage.byTask.map((row) => ({
      task: row.key,
      operations: row.operations,
      released: row.released,
      calls: row.calls,
      credits: row.credits,
      estimated_cost_micros: row.estimated_cost_micros,
      ...valued(row.credits, row.estimated_cost_micros, value),
    })),
    by_model: usage.byModel.map((row) => ({
      service: row.key === "" ? null : row.key,
      model: row.model,
      operations: row.operations,
      calls: row.calls,
      input_tokens: row.input_tokens,
      output_tokens: row.output_tokens,
      images: row.images,
      estimated_cost_micros: row.estimated_cost_micros,
    })),
    by_day: usage.byDay.map((row) => ({
      day: row.key,
      operations: row.operations,
      credits: row.credits,
      estimated_cost_micros: row.estimated_cost_micros,
    })),
    purchases: usage.orders.map(purchaseOf),
    moves: usage.moves.map(moveOf),
    balance: { opening: both(opening), closing: both(closing) },
  }
}

export type UsageStatement = Awaited<ReturnType<typeof usageStatementOf>>
