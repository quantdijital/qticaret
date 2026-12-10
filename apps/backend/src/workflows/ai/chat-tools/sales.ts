import { z } from "@medusajs/framework/zod"
import { readSalesReport } from "../../../api/admin/dashboard/overview/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import {
  NAMELESS,
  compared,
  percentOf,
  sourceWord,
  stageWord,
} from "../../../lib/ai/chat/tools/labels"
import {
  INVALID_RANGE,
  RANGE_FIELDS,
  bucketCell,
  periodOf,
  rangeOfInput,
  readOutput,
} from "../../../lib/ai/chat/tools/types"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"

/**
 * The sales report as a chat tool (adr/0093 §2): `readSalesReport`'s
 * numbers, as `GET /admin/reports/sales` gives them. No personal data.
 */

const SECTIONS = [
  "sales_over_time",
  "order_stages",
  "top_products",
  "categories",
  "brands",
  "promotions",
  "traffic_sources",
] as const

const SalesInput = z
  .object({
    ...RANGE_FIELDS,
    sections: z
      .array(z.enum(SECTIONS))
      .max(SECTIONS.length)
      .optional()
      .describe("Only these lists (more rows of each are returned). Left out: all of them."),
  })
  .strict()

export const salesReportTool: ChatTool<z.infer<typeof SalesInput>> = {
  id: "sales_report",
  kind: "read",
  route: "/admin/reports/sales",
  description:
    "The shop's sales over a period: totals (sales, orders, average order, units) against the period before, sales per day (per hour for one day), orders by stage, best-selling products, sales by category, brand, promotion code and traffic source, and the return/exchange rate. Amounts are in the shop's currency.",
  input: SalesInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const report = await readSalesReport(context.scope, range)
    const { locale } = context
    const currency = report.currency_code.toUpperCase()
    const money = { currency }
    const returns = report.details.returns
    const datasets = [
      datasetOf(
        locale,
        {
          name: "sales_over_time",
          about: `One row per ${report.period.granularity}: this period and the same place in the period before.`,
          columns: [
            {
              key: "bucket",
              tr: report.period.granularity === "day" ? "Gün" : "Saat",
              en: report.period.granularity === "day" ? "Day" : "Hour",
              format: "date",
              from: bucketCell(report.period.granularity),
            },
            { key: "sales", tr: "Satış", en: "Sales", format: "money" },
            { key: "orders", tr: "Sipariş", en: "Orders", format: "number" },
            { key: "units", tr: "Adet", en: "Units", format: "number" },
            {
              key: "previous_sales",
              tr: "Önceki dönem satış",
              en: "Previous sales",
              format: "money",
            },
            {
              key: "previous_orders",
              tr: "Önceki dönem sipariş",
              en: "Previous orders",
              format: "number",
            },
          ],
          ...money,
        },
        report.series
      ),
      datasetOf(
        locale,
        {
          name: "order_stages",
          about: "The period's orders by where they stand now.",
          columns: [
            {
              key: "stage",
              tr: "Aşama",
              en: "Stage",
              format: "text",
              from: (row) => stageWord(locale, row["stage"]),
            },
            { key: "orders", tr: "Sipariş", en: "Orders", format: "number" },
          ],
        },
        Object.entries(report.statuses).map(([stage, orders]) => ({ stage, orders }))
      ),
      datasetOf(
        locale,
        {
          name: "top_products",
          about: "Products sold in the period, the most sales first.",
          columns: [
            { key: "title", tr: "Ürün", en: "Product", format: "text" },
            { key: "units", tr: "Adet", en: "Units", format: "number" },
            { key: "sales", tr: "Satış", en: "Sales", format: "money" },
          ],
          ...money,
        },
        report.top_products
      ),
      datasetOf(
        locale,
        {
          name: "categories",
          about: "Sales by product category, the largest first.",
          columns: [
            {
              key: "name",
              tr: "Kategori",
              en: "Category",
              format: "text",
              from: (row) =>
                row["name"] ??
                (row["kind"] === "other" ? NAMELESS.other[locale] : NAMELESS.category[locale]),
            },
            { key: "sales", tr: "Satış", en: "Sales", format: "money" },
          ],
          ...money,
        },
        report.categories
      ),
      datasetOf(
        locale,
        {
          name: "brands",
          about: "Sales by brand, the largest first.",
          columns: [
            {
              key: "name",
              tr: "Marka",
              en: "Brand",
              format: "text",
              from: (row) => row["name"] ?? NAMELESS.brand[locale],
            },
            { key: "sales", tr: "Satış", en: "Sales", format: "money" },
          ],
          ...money,
        },
        report.details.brands
      ),
      datasetOf(
        locale,
        {
          name: "promotions",
          about:
            "What each promotion code did: orders it went on, discount given, those orders' sales.",
          columns: [
            {
              key: "code",
              tr: "Kod",
              en: "Code",
              format: "text",
              from: (row) => row["code"] ?? NAMELESS.code[locale],
            },
            { key: "orders", tr: "Sipariş", en: "Orders", format: "number" },
            { key: "discount", tr: "İndirim", en: "Discount", format: "money" },
            { key: "sales", tr: "Satış", en: "Sales", format: "money" },
          ],
          ...money,
        },
        report.details.promotions
      ),
      datasetOf(
        locale,
        {
          name: "traffic_sources",
          about: "Orders and sales by where the shopper first came from.",
          columns: [
            {
              key: "source",
              tr: "Kaynak",
              en: "Source",
              format: "text",
              from: (row) => sourceWord(locale, row["source"]),
            },
            { key: "orders", tr: "Sipariş", en: "Orders", format: "number" },
            { key: "sales", tr: "Satış", en: "Sales", format: "money" },
          ],
          ...money,
        },
        report.details.sources
      ),
    ]
    return readOutput(
      context,
      {
        period: periodOf(report.period),
        currency,
        totals: {
          sales: compared(report.totals.sales),
          orders: compared(report.totals.orders),
          average_order: compared(report.totals.average_order),
          units: compared(report.totals.units),
        },
        returns: {
          orders: returns.orders,
          returned_orders: returns.returned,
          exchanged_orders: returns.exchanged,
          return_rate_percent: percentOf(returns.return_rate),
          exchange_rate_percent: percentOf(returns.exchange_rate),
          refunded: Number(returns.refunded),
        },
        ...(report.other_currencies.length > 0
          ? { other_currencies_not_in_totals: report.other_currencies }
          : {}),
        ...(report.capped ? { capped: "too many orders: the numbers cover the first 50,000" } : {}),
      },
      datasets,
      input.sections
    )
  },
}
