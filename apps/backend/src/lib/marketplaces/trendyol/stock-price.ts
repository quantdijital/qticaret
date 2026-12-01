import { z } from "@medusajs/framework/zod"
import { isProviderError } from "../../errors"
import type { StockPriceItem, StockPriceResult } from "../adapter"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"

/**
 * Trendyol's stock and price update (docs/entegrasyonlar/pazaryeri.md §3,
 * T-P4): `POST /inventory/sellers/{id}/products/price-and-inventory`, at
 * most 1000 barcodes a call, a batch whose per-line result is read like a
 * listing batch's (`batch-requests/{id}`, four hours). Money goes in lira.
 *
 * Assumed from the document and to be confirmed on a real account (F16,
 * docs/entegrasyonlar/pazaryeri.md §6): `salePrice` is what the buyer
 * pays, `listPrice` the struck-through price (≥ `salePrice`; equal when
 * there is no discount); the body sent again within fifteen minutes is
 * refused as a 4xx whose key or text names the repeat, read here as
 * `already_sent` (a success: the same values are already there).
 */

export const STOCK_PRICE_BATCH_SIZE = 1000

const submitSchema = z.object({ batchRequestId: z.string().min(1).max(100) })

const lira = (kurus: number) => Math.round(kurus) / 100

/**
 * The repeat named narrowly (review O3): a refusal read as already sent
 * writes the line's hash, so a wider match ("tekrar deneyin", "try again")
 * would leave values that never arrived marked as sent. Trendyol's key
 * (`…duplicate.request`) or its words for the same request; the exact key
 * and text are to be confirmed on a real account (F16, pazaryeri.md §6).
 */
const REPEAT_KEY = /^error_.*duplicate/i
const REPEAT_TEXT = /\b(aynı|same|duplicate)\s+(istek|talep|request)/i
const RETRY_TEXT = /deneyin|try again|retry/i

/** Whether a refusal is Trendyol's "the same request within fifteen minutes". */
export function isRepeatRefusal(error: unknown): boolean {
  if (!isProviderError(error)) {
    return false
  }
  const code = error.providerCode
  if (REPEAT_KEY.test(code)) {
    return true
  }
  if (code !== "http_400" && code !== "http_409" && !code.startsWith("error_")) {
    return false
  }
  const text = error.providerMessage ?? ""
  return REPEAT_TEXT.test(text) && !RETRY_TEXT.test(text)
}

/** The last guard before money leaves (review D2): whole kuruş, a price above 0, stock 0 or more. */
function assertLine(item: StockPriceItem): void {
  const whole = (value: number) => Number.isSafeInteger(value)
  if (!whole(item.quantity) || item.quantity < 0) {
    throw new Error("trendyol: stock-price quantity must be a whole number, 0 or more")
  }
  if (!whole(item.salePrice) || item.salePrice <= 0 || !whole(item.listPrice)) {
    throw new Error("trendyol: stock-price prices must be whole kuruş above 0")
  }
}

/** One line as Trendyol takes it. */
export function stockPriceLine(item: StockPriceItem): Record<string, unknown> {
  return {
    barcode: item.key,
    quantity: item.quantity,
    salePrice: lira(item.salePrice),
    listPrice: lira(Math.max(item.listPrice, item.salePrice)),
  }
}

export function trendyolStockPrice(api: TrendyolApi, credentials: TrendyolCredentials) {
  async function push(items: StockPriceItem[]): Promise<StockPriceResult> {
    if (items.length === 0 || items.length > STOCK_PRICE_BATCH_SIZE) {
      throw new Error("trendyol: 1 to 1000 lines a stock-price call")
    }
    if (items.some((item) => item.currency.toUpperCase() !== "TRY")) {
      throw new Error("trendyol: stock-price in TRY only")
    }
    items.forEach(assertLine)
    try {
      const body = await api.request(credentials, "stock_price", {
        method: "POST",
        path: ["inventory", "sellers", credentials.sellerId, "products", "price-and-inventory"],
        json: { items: items.map(stockPriceLine) },
        schema: submitSchema,
      })
      return { ref: body.batchRequestId, failed: [] }
    } catch (error) {
      if (isRepeatRefusal(error)) {
        return { ref: null, failed: [], alreadySent: true }
      }
      throw error
    }
  }

  return { push }
}
