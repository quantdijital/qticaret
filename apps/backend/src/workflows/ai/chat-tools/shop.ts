import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { readCatalogHealth } from "../../../api/admin/dashboard/catalog-health/read"
import { NOT_ORDERS } from "../../../api/admin/dashboard/orders"
import { windowOf } from "../../../api/admin/dashboard/overview/read"
import { readDashboardTasks } from "../../../api/admin/dashboard/tasks/read"
import { readStockBoard } from "../../../api/admin/stock-board/read"
import { datasetOf } from "../../../lib/ai/chat/datasets"
import type { Dataset } from "../../../lib/ai/chat/datasets"
import { stageWord } from "../../../lib/ai/chat/tools/labels"
import {
  INVALID_RANGE,
  RANGE_FIELDS,
  periodOf,
  rangeOfInput,
  readOutput,
} from "../../../lib/ai/chat/tools/types"
import type { ChatTool, Text } from "../../../lib/ai/chat/tools/types"
import { redactPersonalData } from "../../../lib/ai/redact"
import { LIFECYCLE_FIELDS, STOCK_VIEWS, lifecycleOf, turkishDay } from "../../../lib/dashboard"
import type { LifecycleOrder } from "../../../lib/dashboard"
import { fromMedusaAmount, toMedusaAmount } from "../../../lib/money"
import type { MedusaAmount } from "../../../lib/money"
import { REPORT_CURRENCY } from "../../../lib/reports/currencies"
import { SEARCH_TERMS_MODULE } from "../../../modules/search-terms"
import type SearchTermsModuleService from "../../../modules/search-terms/service"

/**
 * The shop's day-to-day reads as chat tools (adr/0093 §2): storefront
 * searches, what waits for the shop, the catalog's gaps, the stock list
 * and the newest orders. Counts and product data; an order is its number,
 * its total and its stage, never its buyer.
 */

const LISTED_TERMS = 50
const termColumns = [
  { key: "term", tr: "Arama", en: "Search term", format: "text" },
  { key: "searches", tr: "Arama sayısı", en: "Searches", format: "number" },
  { key: "zero_results", tr: "Sonuçsuz", en: "No results", format: "number" },
] as const

/** Shoppers typed the terms: what reads as contact data is taken out of the model's view. */
const termsDataset = (dataset: Dataset): Dataset => ({
  ...dataset,
  masked: { term: dataset.rows.map((row) => redactPersonalData(String(row["term"] ?? ""))) },
})

const RangeInput = z.object(RANGE_FIELDS).strict()

export const searchTermsTool: ChatTool<z.infer<typeof RangeInput>> = {
  id: "search_terms_report",
  kind: "read",
  route: "/admin/reports/search",
  description:
    "What shoppers searched for on the storefront over a period: total searches, searches that found nothing, the most searched terms and the terms that found nothing.",
  input: RangeInput,
  run: async (context, input) => {
    const range = rangeOfInput(input)
    if (range === null) {
      return INVALID_RANGE
    }
    const window = windowOf(range)
    const from = turkishDay(window.from)
    const to = turkishDay(new Date(window.to.getTime() - 1))
    const terms = context.scope.resolve<SearchTermsModuleService>(SEARCH_TERMS_MODULE)
    const [totals, top, zero] = await Promise.all([
      terms.totals(from, to),
      terms.ranked(from, to, { limit: LISTED_TERMS }),
      terms.ranked(from, to, { limit: LISTED_TERMS, zeroOnly: true }),
    ])
    const list = (name: string, about: string, rows: readonly unknown[]) =>
      termsDataset(datasetOf(context.locale, { name, about, columns: termColumns }, rows))
    return readOutput(context, { period: periodOf(window), totals }, [
      list("top_search_terms", "The most searched terms.", top),
      list("search_terms_without_results", "Terms that found nothing, the most often first.", zero),
    ])
  },
}

const NoInput = z.object({}).strict()

const countRows = (
  labels: Readonly<Record<string, Text>>,
  counts: Readonly<Record<string, unknown>>
) =>
  Object.entries(labels).flatMap(([key, label]) =>
    typeof counts[key] === "number" ? [{ key, label, count: counts[key] }] : []
  )

const countDataset = (
  context: { locale: "tr" | "en" },
  name: string,
  about: string,
  rows: ReturnType<typeof countRows>
) =>
  datasetOf(
    context.locale,
    {
      name,
      about,
      columns: [
        {
          key: "item",
          tr: "Konu",
          en: "Item",
          format: "text",
          from: (row) => (row["label"] as Text)[context.locale],
        },
        { key: "count", tr: "Sayı", en: "Count", format: "number" },
      ],
    },
    rows
  )

const TASKS: Readonly<Record<string, Text>> = {
  to_ship: { tr: "Kargolanacak sipariş", en: "Orders to ship" },
  awaiting_payment: { tr: "Ödeme bekleyen sipariş", en: "Orders awaiting payment" },
  low_stock: { tr: "Stoğu azalan kalem", en: "Items low on stock" },
  draft_products: { tr: "Taslak ürün", en: "Draft products" },
  accounting_stopped: { tr: "Muhasebeye gitmeyen kayıt", en: "Accounting records stopped" },
  webhooks_disabled: { tr: "Kapanan webhook", en: "Webhooks disabled" },
  seo_setup_open: { tr: "Açık SEO kurulum adımı", en: "Open SEO setup items" },
  legal_identity_missing: { tr: "Eksik yasal bilgi", en: "Missing legal details" },
}

export const pendingTasksTool: ChatTool<z.infer<typeof NoInput>> = {
  id: "pending_tasks",
  kind: "read",
  route: "/admin/dashboard/tasks",
  description:
    "What waits for the shop right now, as counts: orders to ship, orders awaiting payment, items low on stock, draft products, payments that became no order, accounting records refused, SEO setup items, missing legal details.",
  input: NoInput,
  run: async (context) => {
    const tasks = await readDashboardTasks(context.scope)
    return readOutput(
      context,
      {
        as_of: "now",
        low_stock_threshold: tasks.low_stock_threshold,
        orphan_payments: tasks.orphan_payments,
      },
      [
        countDataset(
          context,
          "pending_tasks",
          "One row per kind of waiting work.",
          countRows(TASKS, tasks)
        ),
      ]
    )
  },
}

const HEALTH: Readonly<Record<string, Text>> = {
  products: { tr: "Toplam ürün", en: "Products" },
  complete: { tr: "Eksiksiz ürün", en: "Complete products" },
  without_image: { tr: "Görseli olmayan", en: "Without an image" },
  without_category: { tr: "Kategorisi olmayan", en: "Without a category" },
  short_description: { tr: "Açıklaması kısa", en: "Short description" },
  missing_dimensions: { tr: "Ağırlık/ölçüsü eksik", en: "Missing weight or dimensions" },
}

export const catalogHealthTool: ChatTool<z.infer<typeof NoInput>> = {
  id: "catalog_health",
  kind: "read",
  route: "/admin/dashboard/catalog-health",
  description:
    "How complete the product catalog is, as counts: products in all, complete ones, and those without an image, without a category, with a short description, or missing weight and dimensions.",
  input: NoInput,
  run: async (context) => {
    const health = await readCatalogHealth(context.scope)
    return readOutput(
      context,
      { as_of: "now", min_description_words: health.min_description_words },
      [countDataset(context, "catalog_health", "One row per check.", countRows(HEALTH, health))]
    )
  },
}

const StockListInput = z
  .object({
    view: z
      .enum(STOCK_VIEWS)
      .default("low")
      .describe("low: at or under the threshold; out: none left."),
    q: z.string().trim().min(1).max(100).optional().describe("A SKU or a product name to search."),
  })
  .strict()

export const stockListTool: ChatTool<z.infer<typeof StockListInput>> = {
  id: "stock_list",
  kind: "read",
  route: "/admin/stock-board",
  description:
    "Stock items by what can be sold now: all, those low on stock or those sold out, the emptiest first (25 items), with how many items each view holds.",
  input: StockListInput,
  run: async (context, input) => {
    const board = await readStockBoard(context.scope, {
      view: input.view,
      offset: 0,
      ...(input.q === undefined ? {} : { q: input.q }),
    })
    return readOutput(
      context,
      { as_of: "now", view: input.view, items_in_view: board.count, items_by_view: board.counts },
      [
        datasetOf(
          context.locale,
          {
            name: "stock_items",
            about:
              "Stock items of the view, with what can be sold now and the low-stock threshold.",
            columns: [
              {
                key: "product",
                tr: "Ürün",
                en: "Product",
                format: "text",
                from: (row) =>
                  (row["variant"] as { product?: { title?: string } | null } | null)?.product
                    ?.title ?? row["title"],
              },
              {
                key: "variant",
                tr: "Varyant",
                en: "Variant",
                format: "text",
                from: (row) => (row["variant"] as { title?: string | null } | null)?.title,
              },
              { key: "sku", tr: "Stok kodu", en: "SKU", format: "text" },
              { key: "available", tr: "Satılabilir", en: "Available", format: "number" },
              { key: "threshold", tr: "Eşik", en: "Threshold", format: "number" },
            ],
          },
          board.items
        ),
      ]
    )
  },
}

const MAX_RECENT_ORDERS = 30
const RecentOrdersInput = z
  .object({ limit: z.number().int().min(1).max(MAX_RECENT_ORDERS).default(10) })
  .strict()

interface RecentOrder extends LifecycleOrder {
  display_id: number | string
  created_at: string | Date
  total: MedusaAmount
  items?: ({ quantity?: number | null } | null)[] | null
}

export const recentOrdersTool: ChatTool<z.infer<typeof RecentOrdersInput>> = {
  id: "recent_orders",
  kind: "read",
  // The panel's list of them names the buyers; this one never reads a name
  route: "/admin/dashboard/recent-orders",
  description:
    "The shop's newest orders (30 at most): order number, when it was placed, its total, units and the stage it is at. No buyer is named. For how many orders are at each stage over a period use sales_report (order_stages).",
  input: RecentOrdersInput,
  run: async (context, input) => {
    const { data } = await context.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["id", "display_id", "created_at", "total", ...LIFECYCLE_FIELDS],
      filters: {
        status: { $nin: NOT_ORDERS },
        is_draft_order: false,
        currency_code: REPORT_CURRENCY,
      },
      pagination: { skip: 0, take: input.limit, order: { created_at: "DESC" } },
    })
    const rows = (data as unknown as RecentOrder[]).map((order) => ({
      order: `#${String(order.display_id)}`,
      created_at: new Date(order.created_at).toISOString(),
      total: toMedusaAmount(fromMedusaAmount(order.total, { allowRounding: true })),
      units: (order.items ?? []).reduce((sum, item) => sum + (item?.quantity ?? 0), 0),
      stage: stageWord(context.locale, lifecycleOf(order)),
    }))
    const currency = REPORT_CURRENCY.toUpperCase()
    return readOutput(context, { as_of: "now", currency }, [
      datasetOf(
        context.locale,
        {
          name: "recent_orders",
          about: "The newest orders in the shop's currency, the latest first.",
          columns: [
            { key: "order", tr: "Sipariş", en: "Order", format: "text" },
            { key: "created_at", tr: "Tarih", en: "Placed", format: "date" },
            { key: "total", tr: "Tutar", en: "Total", format: "money" },
            { key: "units", tr: "Adet", en: "Units", format: "number" },
            { key: "stage", tr: "Aşama", en: "Stage", format: "text" },
          ],
          currency,
        },
        rows
      ),
    ])
  },
}
