import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { windowOf } from "../../../api/admin/dashboard/overview/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import { compared } from "../../../lib/ai/chat/tools/labels"
import {
  INVALID_RANGE,
  RANGE_FIELDS,
  periodOf,
  rangeOfInput,
  readOutput,
} from "../../../lib/ai/chat/tools/types"
import type { ChatTool, Text } from "../../../lib/ai/chat/tools/types"
import { kurus, toMedusaAmount } from "../../../lib/money"
import { RETURN_REQUESTS_MODULE } from "../../../modules/return-requests"
import type ReturnRequestsModuleService from "../../../modules/return-requests/service"
import {
  RETURN_KINDS,
  RETURN_REASONS,
  RETURN_STATUSES,
} from "../../../modules/return-requests/states"

/**
 * Return and exchange requests as a chat tool (adr/0093 Ek 2026-12-07):
 * what `GET /admin/return-requests` lists, counted. A request's reason is
 * a closed choice; the shopper's own note, the decision notes and the
 * buyer never reach the model. The products are the shop's titles.
 */

// Requests read at most per period (docs/04: bulk reads are bounded); past it the answer says so
export const MAX_RETURNS_READ = 2000
const TOP_PRODUCTS = 15

const REASONS: Readonly<Record<(typeof RETURN_REASONS)[number], Text>> = {
  damaged: { tr: "Hasarlı geldi", en: "Arrived damaged" },
  wrong_item: { tr: "Yanlış ürün", en: "Wrong item" },
  not_as_described: { tr: "Açıklamadaki gibi değil", en: "Not as described" },
  changed_mind: { tr: "Fikir değiştirdi", en: "Changed mind" },
  size_issue: { tr: "Beden/ölçü uymadı", en: "Size did not fit" },
  other: { tr: "Diğer", en: "Other" },
}

const STATUSES: Readonly<Record<(typeof RETURN_STATUSES)[number], Text>> = {
  requested: { tr: "Karar bekliyor", en: "Awaiting a decision" },
  approved: { tr: "Onaylandı, ürün bekleniyor", en: "Approved, awaiting the parcel" },
  rejected: { tr: "Reddedildi", en: "Rejected" },
  received: { tr: "Ürün geldi", en: "Received" },
  refunded: { tr: "Para iade edildi", en: "Refunded" },
  canceled: { tr: "İptal edildi", en: "Canceled" },
}

interface RequestRow {
  order_id: string
  kind: string
  status: string
  reason: string
  refund_amount: number | null
  items: unknown
}

interface OrderLines {
  id: string
  items?: ({ id: string; product_id?: string | null; product_title?: string | null } | null)[]
}

const linesOf = (items: unknown): { line_item_id: string; quantity: number }[] =>
  Array.isArray(items)
    ? items.flatMap((line: unknown) => {
        const row = line as { line_item_id?: unknown; quantity?: unknown }
        return typeof row.line_item_id === "string" && typeof row.quantity === "number"
          ? [{ line_item_id: row.line_item_id, quantity: row.quantity }]
          : []
      })
    : []

const countBy = (rows: readonly RequestRow[], key: "kind" | "status" | "reason") => {
  const counts = new Map<string, number>()
  for (const row of rows) {
    counts.set(row[key], (counts.get(row[key]) ?? 0) + 1)
  }
  return counts
}

const RangeInput = z.object(RANGE_FIELDS).strict()

export const returnsReportTool: ChatTool<z.infer<typeof RangeInput>> = {
  id: "returns_report",
  kind: "read",
  route: "/admin/return-requests",
  description:
    "Return and exchange requests opened over a period: how many against the period before, by reason (a fixed list: damaged, wrong item, not as described, changed mind, size, other), by where they stand now, returns against exchanges, the money refunded, and the products sent back most (units). No shopper's words or name. For the share of orders returned use sales_report; for cancelled orders, sales_report order_stages.",
  input: RangeInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const window = windowOf(range)
    const service = context.scope.resolve<ReturnRequestsModuleService>(RETURN_REQUESTS_MODULE)
    const select = ["order_id", "kind", "status", "reason", "refund_amount", "items"]
    const [[rows, count], [, previous]] = await Promise.all([
      service.listAndCountReturnRequests(
        { created_at: { $gte: window.from, $lt: window.to } },
        { select, take: MAX_RETURNS_READ, order: { created_at: "DESC" } }
      ),
      service.listAndCountReturnRequests(
        { created_at: { $gte: window.previousFrom, $lt: window.previousTo } },
        { select: ["id"], take: 1 }
      ),
    ])
    const requests = rows as unknown as RequestRow[]
    const refunded = requests.reduce(
      (sum, row) => sum + (row.status === "refunded" ? (row.refund_amount ?? 0) : 0),
      0
    )
    const orderIds = [...new Set(requests.map((row) => row.order_id))]
    const { data } = orderIds.length
      ? await context.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "order",
          fields: ["id", "items.id", "items.product_id", "items.product_title"],
          filters: { id: orderIds },
        })
      : { data: [] }
    const lineProducts = new Map<string, { key: string; title: string }>()
    for (const order of data as unknown as OrderLines[]) {
      for (const item of order.items ?? []) {
        if (item) {
          lineProducts.set(item.id, {
            key: item.product_id ?? item.product_title ?? item.id,
            title: item.product_title ?? "",
          })
        }
      }
    }
    const products = new Map<string, { title: string; units: number; requests: number }>()
    for (const row of requests) {
      const touched = new Set<string>()
      for (const line of linesOf(row.items)) {
        const product = lineProducts.get(line.line_item_id)
        if (!product) {
          continue
        }
        const entry = products.get(product.key) ?? { title: product.title, units: 0, requests: 0 }
        entry.units += line.quantity
        if (!touched.has(product.key)) {
          touched.add(product.key)
          entry.requests += 1
        }
        products.set(product.key, entry)
      }
    }
    const { locale } = context
    const labelled = (
      counts: Map<string, number>,
      words: Readonly<Record<string, Text>>,
      keys: readonly string[]
    ) => keys.map((key) => ({ label: words[key]?.[locale] ?? key, count: counts.get(key) ?? 0 }))
    const countColumns = (tr: string, en: string) =>
      [
        { key: "label", tr, en, format: "text" },
        { key: "count", tr: "Talep", en: "Requests", format: "number" },
      ] as const
    const kinds = countBy(requests, "kind")
    return readOutput(
      context,
      {
        period: periodOf(window),
        currency: "TRY",
        requests: compared({ current: count, previous }),
        returns: kinds.get(RETURN_KINDS[0]) ?? 0,
        exchanges: kinds.get(RETURN_KINDS[1]) ?? 0,
        refunded_total: Number(toMedusaAmount(kurus(Math.round(refunded)))),
        ...(count > requests.length
          ? { capped: `only the newest ${String(MAX_RETURNS_READ)} requests are counted` }
          : {}),
      },
      [
        datasetOf(
          locale,
          {
            name: "return_reasons",
            about: "Requests of the period by the reason the shopper chose.",
            columns: countColumns("Neden", "Reason"),
          },
          labelled(countBy(requests, "reason"), REASONS, RETURN_REASONS)
        ),
        datasetOf(
          locale,
          {
            name: "return_statuses",
            about: "Requests of the period by where they stand now.",
            columns: countColumns("Durum", "Status"),
          },
          labelled(countBy(requests, "status"), STATUSES, RETURN_STATUSES)
        ),
        datasetOf(
          locale,
          {
            name: "most_returned_products",
            about: "The products sent back most in the period's requests, by units.",
            columns: [
              { key: "title", tr: "Ürün", en: "Product", format: "text" },
              { key: "units", tr: "Adet", en: "Units", format: "number" },
              { key: "requests", tr: "Talep", en: "Requests", format: "number" },
            ],
          },
          [...products.values()].sort((a, b) => b.units - a.units).slice(0, TOP_PRODUCTS)
        ),
      ]
    )
  },
}
