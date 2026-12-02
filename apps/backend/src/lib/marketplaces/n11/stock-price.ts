import type { StockPriceItem, StockPriceResult } from "../adapter"
import type { N11Api } from "./client"
import type { N11Credentials } from "./credentials"
import { N11_INTEGRATOR, n11Lira, taskRejected, taskSchema } from "./tasks"

/**
 * N11's price and stock update (developer.n11.com, urun-fiyat-stok-
 * guncelleme): `POST /ms/product/tasks/price-stock-update`, at most 1000
 * SKUs a task, read back like a product task (`tasks.ts`). Rules from the
 * document: list and sale price go together, a dot and two decimals,
 * `listPrice ≥ salePrice`; stock up to 999,999. The stock code is the
 * listing's key (`listings.ts`). An n11depom product takes the price only
 * (its stock is N11's): such a line comes back as a failed task line.
 */

export const N11_STOCK_PRICE_BATCH = 1000
export const N11_MAX_QUANTITY = 999_999

/** The last guard before money leaves: whole kuruş, a price above 0, stock 0 to 999,999. */
function assertLine(item: StockPriceItem): void {
  const whole = (value: number) => Number.isSafeInteger(value)
  if (!whole(item.quantity) || item.quantity < 0 || item.quantity > N11_MAX_QUANTITY) {
    throw new Error("n11: stock-price quantity must be a whole number, 0 to 999999")
  }
  if (!whole(item.salePrice) || item.salePrice <= 0 || !whole(item.listPrice)) {
    throw new Error("n11: stock-price prices must be whole kuruş above 0")
  }
}

/** One SKU as N11 takes it. */
export function n11StockPriceLine(item: StockPriceItem): Record<string, unknown> {
  return {
    stockCode: item.key,
    quantity: item.quantity,
    salePrice: n11Lira(item.salePrice),
    listPrice: n11Lira(Math.max(item.listPrice, item.salePrice)),
    currencyType: "TL",
  }
}

export function n11StockPrice(api: N11Api, credentials: N11Credentials) {
  async function push(items: StockPriceItem[]): Promise<StockPriceResult> {
    if (items.length === 0 || items.length > N11_STOCK_PRICE_BATCH) {
      throw new Error("n11: 1 to 1000 lines a stock-price task")
    }
    if (items.some((item) => item.currency.toUpperCase() !== "TRY")) {
      throw new Error("n11: stock-price in TRY only")
    }
    items.forEach(assertLine)
    const body = await api.request(credentials, "stock_price", {
      method: "POST",
      path: ["ms", "product", "tasks", "price-stock-update"],
      json: { payload: { integrator: N11_INTEGRATOR, skus: items.map(n11StockPriceLine) } },
      schema: taskSchema,
    })
    if (body.status?.toUpperCase() === "REJECT") {
      throw taskRejected(body.reasons)
    }
    return { ref: String(body.id), failed: [] }
  }

  return { push }
}
