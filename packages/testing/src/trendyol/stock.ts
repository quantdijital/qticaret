import type { FakeTrendyolListings } from "./listings"

/**
 * The fake Trendyol's stock and price update (T-P4, docs/entegrasyonlar/
 * pazaryeri.md §3, §11): `POST /inventory/sellers/{id}/products/price-and-
 * inventory`, at most 1000 lines, answered with a batch read where the
 * listings' batches are. The same body again within fifteen minutes is
 * refused (Trendyol's documented rule; its exact words are assumed, F16).
 * Knobs: a barcode refused in the batch result, the clock.
 */

export interface FakeTrendyolStockLine {
  barcode: string
  quantity: number
  salePrice: number
  listPrice: number
}

export interface FakeTrendyolStock {
  /** Bodies accepted, in order. */
  sent: FakeTrendyolStockLine[][]
  /** A barcode's refusal reasons in its batch result. */
  refuse: Map<string, string[]>
  /** Milliseconds now; a test moves it past the fifteen minutes. */
  now: () => number
  /** Each accepted body's text and when, for the repeat rule. */
  recent: Map<string, number>
}

export const STOCK_REPEAT_MS = 15 * 60 * 1000
export const STOCK_REPEAT_KEY = "price.inventory.duplicate.request"

export function fakeTrendyolStock(): FakeTrendyolStock {
  return { sent: [], refuse: new Map(), now: () => Date.now(), recent: new Map() }
}

let nextBatch = 1

const lineOf = (item: Record<string, unknown>): FakeTrendyolStockLine => ({
  barcode: typeof item["barcode"] === "string" ? item["barcode"] : "",
  quantity: Number(item["quantity"] ?? 0),
  salePrice: Number(item["salePrice"] ?? 0),
  listPrice: Number(item["listPrice"] ?? 0),
})

/** The stock-price answer for a path, or undefined when the path is not its. */
export function stockAnswer(
  stock: FakeTrendyolStock,
  listings: FakeTrendyolListings,
  method: string,
  path: string,
  body: unknown,
  sellerId: string
): { status: number; body: unknown } | undefined {
  if (
    method !== "POST" ||
    path !== `/integration/inventory/sellers/${sellerId}/products/price-and-inventory`
  ) {
    return undefined
  }
  const raw = (body as { items?: unknown } | null)?.items
  const items = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : []
  if (items.length === 0 || items.length > 1000) {
    return { status: 400, body: { errors: [{ key: "items.size", message: "1-1000 items" }] } }
  }
  const text = JSON.stringify(items)
  const at = stock.now()
  const seen = stock.recent.get(text)
  if (seen !== undefined && at - seen < STOCK_REPEAT_MS) {
    return {
      status: 400,
      body: {
        errors: [
          {
            key: STOCK_REPEAT_KEY,
            message: "Aynı istek 15 dakika içinde tekrar gönderilemez.",
          },
        ],
      },
    }
  }
  stock.recent.set(text, at)
  const lines = items.map(lineOf)
  stock.sent.push(lines)
  const results = lines.map((line) => {
    const reasons = stock.refuse.get(line.barcode)
    const row = listings.products.get(line.barcode)
    if (reasons) {
      return { barcode: line.barcode, ok: false, reasons }
    }
    if (!row) {
      return { barcode: line.barcode, ok: false, reasons: ["Ürün bulunamadı."] }
    }
    row.quantity = line.quantity
    row.salePrice = line.salePrice
    return { barcode: line.barcode, ok: true, reasons: [] }
  })
  const id = `stock-batch-${String(nextBatch++)}`
  listings.batches.set(id, { done: !listings.holdBatches, items: results })
  return { status: 200, body: { batchRequestId: id } }
}
