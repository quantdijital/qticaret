import { z } from "@medusajs/framework/zod"
import { MAX_ORDERS_READ, ordersBetween } from "../../../api/admin/dashboard/orders"
import { windowOf } from "../../../api/admin/dashboard/overview/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import type { Dataset } from "../../../lib/ai/chat/datasets"
import {
  INVALID_RANGE,
  RANGE_FIELDS,
  periodOf,
  rangeOfInput,
  readOutput,
} from "../../../lib/ai/chat/tools/types"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"
import { redactPersonalData } from "../../../lib/ai/redact"
import { fromMedusaAmount, kurus, toMedusaAmount } from "../../../lib/money"
import type { MedusaAmount } from "../../../lib/money"
import { REPORT_CURRENCY } from "../../../lib/reports/currencies"

/**
 * Orders by province as a chat tool (adr/0093 Ek 2026-12-07): the
 * period's orders (as the sales report reads them) counted per shipping
 * province, the city where none was given. The province alone: never a
 * street, a district, a postcode or the buyer. A province is typed at
 * checkout on some forms: what reads as contact data is masked and a
 * long one cut.
 */

const MAX_PROVINCE_CHARS = 40
const DEFAULT_ROWS = 15
const MAX_ROWS = 81
// A province with fewer orders than this is not named to the model (PR #707 review): with a
// short period and another tool's order numbers, one order could be tied to its province.
// The table the person sees names it: the data is theirs
const MIN_NAMED_ORDERS = 3
const FEW = { tr: "(az siparişli il)", en: "(province with few orders)" } as const

interface ProvinceOrder {
  status: string
  currency_code: string
  total: MedusaAmount
  shipping_address?: { province?: string | null; city?: string | null } | null
}

/** The province as one key: trimmed, one space, Turkish lower case; null when none. */
export function provinceKey(order: ProvinceOrder): { key: string; label: string } | null {
  const address = order.shipping_address
  const raw = [address?.province?.trim(), address?.city?.trim()].find(
    (value) => value !== undefined && value !== ""
  )
  if (!raw) {
    return null
  }
  const label = Array.from(raw.replace(/\s+/g, " ")).slice(0, MAX_PROVINCE_CHARS).join("")
  return { key: label.toLocaleLowerCase("tr-TR"), label }
}

const ProvinceInput = z
  .object({
    ...RANGE_FIELDS,
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_ROWS)
      .default(DEFAULT_ROWS)
      .describe("How many provinces to list, the most orders first."),
  })
  .strict()

export const ordersByProvinceTool: ChatTool<z.infer<typeof ProvinceInput>> = {
  id: "orders_by_province",
  kind: "read",
  route: "/admin/reports/sales",
  description:
    "Where the period's orders were shipped, by province (il) only: orders, sales and share per province, the most orders first, with how many orders had no address (digital or pickup). No street, district or buyer. A province with fewer than 3 orders is not named to you; the table the person sees names it, so show the table rather than list those.",
  input: ProvinceInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const window = windowOf(range)
    const { rows, count } = await ordersBetween<ProvinceOrder>(
      context.scope,
      [
        "id",
        "status",
        "currency_code",
        "total",
        "shipping_address.province",
        "shipping_address.city",
      ],
      window.from,
      window.to
    )
    const provinces = new Map<string, { province: string; orders: number; kurus: number }>()
    let orders = 0
    let unknown = 0
    for (const order of rows) {
      if (order.status === "canceled" || order.currency_code !== REPORT_CURRENCY) {
        continue
      }
      orders += 1
      const place = provinceKey(order)
      if (place === null) {
        unknown += 1
        continue
      }
      const entry = provinces.get(place.key) ?? { province: place.label, orders: 0, kurus: 0 }
      entry.orders += 1
      entry.kurus += fromMedusaAmount(order.total, { allowRounding: true })
      provinces.set(place.key, entry)
    }
    const listed = [...provinces.values()]
      .sort((a, b) => b.orders - a.orders || b.kurus - a.kurus)
      .slice(0, input.limit)
      .map((row) => ({
        // Kept and shown as cleaned: nothing that reads as contact data stays in the stored table
        province: redactPersonalData(row.province),
        orders: row.orders,
        sales: toMedusaAmount(kurus(row.kurus)),
        share: orders ? (row.orders / orders) * 100 : 0,
      }))
    const dataset: Dataset = datasetOf(
      context.locale,
      {
        name: "orders_by_province",
        about: "The period's orders per shipping province, the most orders first.",
        columns: [
          { key: "province", tr: "İl", en: "Province", format: "text" },
          { key: "orders", tr: "Sipariş", en: "Orders", format: "number" },
          { key: "sales", tr: "Satış", en: "Sales", format: "money" },
          { key: "share", tr: "Pay (%)", en: "Share (%)", format: "percent" },
        ],
        currency: REPORT_CURRENCY.toUpperCase(),
      },
      listed
    )
    return readOutput(
      context,
      {
        period: periodOf(window),
        currency: REPORT_CURRENCY.toUpperCase(),
        orders,
        provinces: provinces.size,
        orders_without_address: unknown,
        ...(count > MAX_ORDERS_READ
          ? { capped: `only the first ${String(MAX_ORDERS_READ)} orders are counted` }
          : {}),
      },
      [
        {
          ...dataset,
          masked: {
            province: listed.map((row) =>
              row.orders < MIN_NAMED_ORDERS ? FEW[context.locale] : row.province
            ),
          },
        },
      ]
    )
  },
}
