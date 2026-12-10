import { z } from "@medusajs/framework/zod"
import { readFinanceReport } from "../../../api/admin/reports/finance/read"
import { readStockReport } from "../../../api/admin/reports/stock/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import type { ColumnSpec } from "../../../lib/ai/chat/datasets"
import {
  INVALID_RANGE,
  RANGE_FIELDS,
  periodOf,
  rangeOfInput,
  readOutput,
} from "../../../lib/ai/chat/tools/types"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"

/**
 * The finance and stock reports as chat tools (adr/0093 §2): what
 * `GET /admin/reports/finance` and `GET /admin/reports/stock` give. No
 * personal data: rates, payment methods, disputes by order number, and
 * stock items by product and SKU.
 */

const RangeInput = z.object(RANGE_FIELDS).strict()

export const financeReportTool: ChatTool<z.infer<typeof RangeInput>> = {
  id: "finance_report",
  kind: "read",
  route: "/admin/reports/finance",
  description:
    "The shop's money over a period: VAT by rate (base, tax, gross), collections and refunds by payment method (captured, refunded, net), and card disputes (chargebacks) by order number. Amounts are in the shop's currency.",
  input: RangeInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const report = await readFinanceReport(context.scope, range)
    const { locale } = context
    const currency = report.currency_code.toUpperCase()
    const datasets = [
      datasetOf(
        locale,
        {
          name: "vat_by_rate",
          about: "The period's sales by VAT rate.",
          columns: [
            { key: "rate", tr: "KDV oranı", en: "VAT rate", format: "percent" },
            { key: "base", tr: "Matrah", en: "Base", format: "money" },
            { key: "tax", tr: "KDV", en: "VAT", format: "money" },
            { key: "gross", tr: "Brüt", en: "Gross", format: "money" },
          ],
          currency,
        },
        report.vat
      ),
      datasetOf(
        locale,
        {
          name: "payments_by_method",
          about: "Collections and refunds by payment method, the most collected first.",
          columns: [
            { key: "method", tr: "Ödeme yöntemi", en: "Payment method", format: "text" },
            { key: "payments", tr: "Ödeme", en: "Payments", format: "number" },
            { key: "captured", tr: "Tahsilat", en: "Captured", format: "money" },
            { key: "refunded", tr: "İade", en: "Refunded", format: "money" },
            { key: "net", tr: "Net", en: "Net", format: "money" },
          ],
          currency,
        },
        report.payments
      ),
      datasetOf(
        locale,
        {
          name: "chargebacks",
          about: "Card disputes opened in the period, by order number.",
          columns: [
            {
              key: "order",
              tr: "Sipariş",
              en: "Order",
              format: "text",
              from: (row) => {
                const id = row["order_display_id"]
                return typeof id === "number" || typeof id === "string" ? `#${String(id)}` : null
              },
            },
            { key: "provider", tr: "Sağlayıcı", en: "Provider", format: "text" },
            { key: "reason", tr: "Neden", en: "Reason", format: "text" },
            { key: "status", tr: "Durum", en: "Status", format: "text" },
            { key: "amount", tr: "Tutar", en: "Amount", format: "money" },
            { key: "opened_at", tr: "Açıldı", en: "Opened", format: "date" },
            { key: "due_at", tr: "Son yanıt", en: "Answer due", format: "date" },
          ],
          currency,
        },
        report.chargebacks
      ),
    ]
    return readOutput(
      context,
      {
        period: periodOf(report.period),
        currency,
        ...(report.other_currencies.length > 0
          ? {
              other_currencies_not_included: report.other_currencies.map((each) => ({
                currency: each.currency_code,
                orders: each.orders,
              })),
            }
          : {}),
        ...(report.capped ? { capped: "too many orders: the numbers cover the first 50,000" } : {}),
      },
      datasets
    )
  },
}

const stockColumns: readonly ColumnSpec[] = [
  { key: "product_title", tr: "Ürün", en: "Product", format: "text" },
  { key: "variant_title", tr: "Varyant", en: "Variant", format: "text" },
  { key: "sku", tr: "Stok kodu", en: "SKU", format: "text" },
  { key: "on_hand", tr: "Eldeki", en: "On hand", format: "number" },
  { key: "cost", tr: "Birim maliyet", en: "Unit cost", format: "money" },
  { key: "value", tr: "Stok değeri", en: "Stock value", format: "money" },
  { key: "sold", tr: "Dönemde satılan", en: "Sold in period", format: "number" },
  { key: "turnover", tr: "Devir hızı", en: "Turnover", format: "number" },
]

const STOCK_LISTS = [
  ["most_valuable_stock", "value", "Stock on the shelf, the most valuable first."],
  ["slowest_turning_stock", "slow", "Stock on the shelf, the slowest turning first."],
  ["idle_stock", "idle", "Stock on the shelf with no sale lately."],
  ["stock_without_cost", "uncosted", "Stock on the shelf whose cost is not entered."],
] as const

export const stockReportTool: ChatTool<z.infer<typeof RangeInput>> = {
  id: "stock_report",
  kind: "read",
  route: "/admin/reports/stock",
  description:
    "The shop's stock report: total stock value at cost, units, items with and without a cost, idle stock (no sale for 90 days), and lists of the most valuable, slowest turning, idle and uncosted items. The period sets what counts as sold and the turnover. For which items are low or out of stock use stock_list.",
  input: RangeInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const report = await readStockReport(context.scope, range)
    const currency = report.currency_code.toUpperCase()
    const totals = report.totals
    return readOutput(
      context,
      {
        period: periodOf(report.period),
        currency,
        idle_after_days: report.idle_days,
        totals: {
          ...totals,
          value: Number(totals.value),
          idle_value: Number(totals.idle_value),
        },
        ...(report.capped
          ? { capped: "too many items: the numbers cover the first ones read" }
          : {}),
      },
      STOCK_LISTS.map(([name, list, about]) =>
        datasetOf(context.locale, { name, about, columns: stockColumns, currency }, report[list])
      )
    )
  },
}
