import { z } from "@medusajs/framework/zod"
import { readCustomersReport } from "../../../api/admin/reports/customers/read"
import { aliasOf, datasetOf } from "../../../lib/ai/chat/datasets"
import type { Dataset } from "../../../lib/ai/chat/datasets"
import { NAMELESS, compared, percentOf } from "../../../lib/ai/chat/tools/labels"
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
 * The customers report as a chat tool (adr/0093 §2, §4): what
 * `GET /admin/reports/customers` gives. Its top spenders are people: the
 * model is shown an alias in place of each name, the table the server
 * builds shows the names, and the turn is recorded as a read of personal
 * data (the route's own rule, adr/0011).
 */

const CustomersInput = z.object(RANGE_FIELDS).strict()

export const customersReportTool: ChatTool<z.infer<typeof CustomersInput>> = {
  id: "customers_report",
  kind: "read",
  route: "/admin/reports/customers",
  description:
    'The shop\'s customers over a period: new customers against the period before (registered and guest), new customers per day, how many buyers had bought before (returning rate), average spend per buyer, and the ten customers who spent most. Customers are named by an alias (e.g. "Müşteri 3FA9"); write the alias as it is, the person is shown the real name.',
  input: CustomersInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const report = await readCustomersReport(context.scope, range)
    const { locale } = context
    const currency = report.currency_code.toUpperCase()
    context.turn.sensitive.add("customer")
    const aliases = report.top.map((row) => aliasOf(locale, row.customer_id))
    report.top.forEach((row, index) => {
      const alias = aliases[index]
      if (alias !== undefined) {
        context.turn.aliases.set(alias, row.name ?? NAMELESS.customer[locale])
      }
    })
    const top: Dataset = {
      ...datasetOf(
        locale,
        {
          name: "top_customers",
          about: "The customers who spent most in the period (aliases stand for their names).",
          columns: [
            {
              key: "customer",
              tr: "Müşteri",
              en: "Customer",
              format: "text",
              from: (row) => row["name"] ?? NAMELESS.customer[locale],
            },
            { key: "orders", tr: "Sipariş", en: "Orders", format: "number" },
            { key: "spent", tr: "Harcama", en: "Spent", format: "money" },
          ],
          currency,
        },
        report.top
      ),
      masked: { customer: aliases },
    }
    const granularity = report.period.granularity
    const joined = datasetOf(
      locale,
      {
        name: "new_customers_over_time",
        about: `New customers per ${granularity}: this period and the same place in the period before.`,
        columns: [
          {
            key: "bucket",
            tr: granularity === "day" ? "Gün" : "Saat",
            en: granularity === "day" ? "Day" : "Hour",
            format: "date",
            from: bucketCell(granularity),
          },
          { key: "current", tr: "Yeni müşteri", en: "New customers", format: "number" },
          { key: "previous", tr: "Önceki dönem", en: "Previous period", format: "number" },
        ],
      },
      report.series
    )
    return readOutput(
      context,
      {
        period: periodOf(report.period),
        currency,
        new_customers: {
          ...compared(report.new_customers),
          registered: report.new_customers.registered,
          guest: report.new_customers.guest,
        },
        buyers: report.buyers,
        returning_buyers: report.returning,
        returning_rate_percent: percentOf(report.returning_rate),
        spent_per_buyer: Number(report.spent_per_buyer),
        ...(report.capped
          ? { capped: "too many rows: the numbers cover the first ones read" }
          : {}),
      },
      [joined, top]
    )
  },
}
