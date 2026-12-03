import type { UsageStatement } from "./statement"

/**
 * The usage statement as one CSV file (docs/23: invoicing after the fact):
 * one table, its first column naming the section (`summary`, `task`,
 * `model`, `day`, `purchase`, `move`), so a spreadsheet filters it. Money
 * in USD micros as the statement gives it, and in USD beside it; a
 * purchase's amount in kuruş. A text a person typed (a note, a reference)
 * that a spreadsheet would read as a formula is written as text (a
 * leading apostrophe, the OWASP rule).
 */

type Cell = string | number | boolean | null | undefined | Date

// The byte-order mark, written as a code: an invisible character in the source is easily lost
const BOM = String.fromCharCode(0xfeff)

const FORMULA = /^[=+\-@\t\r]/

export function csvCell(value: Cell): string {
  if (value === null || value === undefined) {
    return ""
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  const text =
    value instanceof Date ? value.toISOString() : FORMULA.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const line = (cells: readonly Cell[]) => cells.map(csvCell).join(",")

/**
 * Micros as US dollars, to six decimals (1 USD = 1,000,000 micros): a
 * number, so a loss's minus sign is never taken for a formula's.
 */
export const usd = (micros: number): number => Number((micros / 1_000_000).toFixed(6))

const HEADER = [
  "section",
  "key",
  "detail",
  "operations",
  "calls",
  "credits",
  "estimated_cost_usd",
  "sale_value_usd",
  "margin_usd",
  "input_tokens",
  "output_tokens",
  "images",
  "amount_kurus",
  "currency",
  "actor",
  "at",
  "note",
] as const

type Column = (typeof HEADER)[number]

const row = (section: string, cells: Partial<Record<Column, Cell>>) =>
  line(HEADER.map((name) => (name === "section" ? section : cells[name])))

export function statementCsv(
  statement: UsageStatement,
  shop: { id: string; name: string; shop_no: string }
): string {
  const { totals, allowance, balance } = statement
  const summary = (key: string, detail: Cell, extra: Partial<Record<Column, Cell>> = {}) =>
    row("summary", { key, detail, ...extra })
  const lines = [
    line(HEADER),
    summary("shop", shop.name, { note: `${shop.shop_no} ${shop.id}` }),
    summary("period", statement.period, {
      at: statement.from,
      note: `to ${statement.to.toISOString()}`,
    }),
    summary("credit_value_usd", usd(statement.credit_value_micros)),
    summary("operations", null, { operations: totals.operations, calls: totals.calls }),
    summary("credits_charged", "plan+purchased", { credits: totals.credits_charged.total }),
    summary("credits_charged", "plan", { credits: totals.credits_charged.plan }),
    summary("credits_charged", "purchased", { credits: totals.credits_charged.purchased }),
    summary("credits_given_back", "plan+purchased", { credits: totals.credits_given_back.total }),
    summary("credits_net", "plan+purchased", {
      credits: totals.credits_net.total,
      estimated_cost_usd: usd(totals.estimated_cost_micros),
      sale_value_usd: usd(totals.sale_value_micros),
      margin_usd: usd(totals.margin_micros),
    }),
    summary("allowance", allowance.allowance, { credits: allowance.used }),
    summary("balance_opening", "plan+purchased", { credits: balance.opening.total }),
    summary("balance_closing", "plan+purchased", { credits: balance.closing.total }),
    summary("would_be_invoice", "informational", {
      credits: statement.would_be_invoice.credits,
      sale_value_usd: usd(statement.would_be_invoice.value_micros),
    }),
    ...statement.by_task.map((task) =>
      row("task", {
        key: task.task,
        operations: task.operations,
        calls: task.calls,
        credits: task.credits,
        estimated_cost_usd: usd(task.estimated_cost_micros),
        sale_value_usd: usd(task.sale_value_micros),
        margin_usd: usd(task.margin_micros),
      })
    ),
    ...statement.by_model.map((model) =>
      row("model", {
        key: model.service,
        detail: model.model,
        operations: model.operations,
        calls: model.calls,
        estimated_cost_usd: usd(model.estimated_cost_micros),
        input_tokens: model.input_tokens,
        output_tokens: model.output_tokens,
        images: model.images,
      })
    ),
    ...statement.by_day.map((day) =>
      row("day", {
        key: day.day,
        operations: day.operations,
        credits: day.credits,
        estimated_cost_usd: usd(day.estimated_cost_micros),
      })
    ),
    ...statement.purchases.map((purchase) =>
      row("purchase", {
        key: purchase.id,
        detail: purchase.pack_name,
        credits: purchase.credits,
        amount_kurus: purchase.amount,
        currency: purchase.currency,
        actor: purchase.decided_by,
        at: purchase.decided_at,
        note: [purchase.method, purchase.reference].filter(Boolean).join(" "),
      })
    ),
    ...statement.moves.map((move) =>
      row("move", {
        key: move.kind,
        detail: move.bucket,
        credits: move.amount,
        actor: move.actor,
        at: move.created_at,
        note: move.note,
      })
    ),
  ]
  // Excel reads UTF-8 (a shop's Turkish name) only after the byte-order mark
  return `${BOM}${lines.join("\r\n")}\r\n`
}
