import { fakeTrendyolAccount, startFakeTrendyol, STOCK_REPEAT_MS } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import type { FailureLog } from "../../../clients/failure-log"
import { ProviderError } from "../../../errors"
import type { StockPriceItem } from "../../adapter"
import { createTrendyolAdapter } from "../adapter"
import { createTrendyolApi } from "../client"
import { isRepeatRefusal, stockPriceLine } from "../stock-price"

const quiet = () => undefined
const http = {
  sleep: () => Promise.resolve(),
  logger: { error: quiet, warn: quiet, info: quiet, debug: quiet },
  failureLog: (): FailureLog => ({
    note: () => Promise.resolve(),
    recent: () => Promise.resolve([]),
  }),
}
const market = { market: "default" }
const account = fakeTrendyolAccount()
let fake: FakeTrendyol

const adapter = () =>
  createTrendyolAdapter(
    {
      channel: "trendyol",
      market: "default",
      settings: { seller_id: account.sellerId, test_mode: false },
      secrets: { api_key: account.apiKey, api_secret: account.apiSecret },
    },
    createTrendyolApi({ baseUrl: fake.url, http })
  )

const item = (key: string, quantity = 3): StockPriceItem => ({
  key,
  quantity,
  salePrice: 13_890,
  listPrice: 15_990,
  currency: "TRY",
})

const listed = (barcode: string) =>
  fake.listings.products.set(barcode, {
    id: 1,
    barcode,
    productMainId: "prod_1",
    title: "Çelik bıçak",
    approved: true,
    rejected: false,
    archived: false,
    onSale: true,
    quantity: 0,
    salePrice: 0,
    reasons: [],
  })

beforeAll(async () => {
  fake = await startFakeTrendyol(account)
})

afterAll(() => fake.close())

describe("Trendyol stock and price", () => {
  it("sends lira, a list price never under the sale price, and reads the batch", async () => {
    listed("B-1")
    const result = await adapter().pushStockPrice?.(market, [item("B-1")])
    expect(result?.ref).toMatch(/^stock-batch-/)
    expect(fake.stock.sent.at(-1)).toEqual([
      { barcode: "B-1", quantity: 3, salePrice: 138.9, listPrice: 159.9 },
    ])
    const poll = await adapter().pollStockPrice?.(market, result?.ref ?? "")
    expect(poll).toEqual({ done: true, items: [{ key: "B-1", ok: true, issues: [] }] })
    expect(fake.listings.products.get("B-1")?.quantity).toBe(3)
    expect(stockPriceLine({ ...item("X"), listPrice: 100 })["listPrice"]).toBe(138.9)
  })

  it("reads the same body within fifteen minutes as already sent, and sends it after", async () => {
    listed("B-2")
    let now = Date.now()
    fake.stock.now = () => now
    const first = await adapter().pushStockPrice?.(market, [item("B-2", 5)])
    expect(first?.alreadySent).toBeUndefined()
    const again = await adapter().pushStockPrice?.(market, [item("B-2", 5)])
    expect(again).toEqual({ ref: null, failed: [], alreadySent: true })
    now += STOCK_REPEAT_MS + 1
    const later = await adapter().pushStockPrice?.(market, [item("B-2", 5)])
    expect(later?.ref).toMatch(/^stock-batch-/)
  })

  it("tells a refused line with Trendyol's words in the batch", async () => {
    listed("B-3")
    fake.stock.refuse.set("B-3", ["Fiyat aralık dışında."])
    const result = await adapter().pushStockPrice?.(market, [item("B-3")])
    const poll = await adapter().pollStockPrice?.(market, result?.ref ?? "")
    expect(poll?.items[0]).toMatchObject({ key: "B-3", ok: false })
    expect(poll?.items[0]?.issues[0]?.text).toBe("Fiyat aralık dışında.")
  })

  it("lets other refusals through as failures", async () => {
    fake.queue({ status: 400, body: { errors: [{ key: "invalid.barcode", message: "Hatalı" }] } })
    await expect(adapter().pushStockPrice?.(market, [item("B-4")])).rejects.toThrow()
    expect(() => stockPriceLine(item("B-5"))).not.toThrow()
  })

  it("names a repeat only by Trendyol's key or words", () => {
    const refusal = (code: string, message?: string) =>
      new ProviderError({
        provider: "trendyol",
        providerCode: code,
        retryable: false,
        ...(message ? { providerMessage: message } : {}),
      })
    expect(isRepeatRefusal(refusal("error_price.inventory.duplicate.request"))).toBe(true)
    expect(isRepeatRefusal(refusal("http_400", "Aynı istek 15 dakika içinde gönderildi"))).toBe(
      true
    )
    expect(isRepeatRefusal(refusal("error_invalid.barcode", "Hatalı barkod"))).toBe(false)
    expect(isRepeatRefusal(refusal("http_503", "duplicate"))).toBe(false)
    expect(isRepeatRefusal(new Error("duplicate"))).toBe(false)
    // A busy or failed call is no repeat: its values may never have arrived (O3)
    expect(isRepeatRefusal(refusal("http_400", "Lütfen daha sonra tekrar deneyin"))).toBe(false)
    expect(isRepeatRefusal(refusal("http_409", "Aynı istek işleniyor, tekrar deneyin"))).toBe(false)
    expect(isRepeatRefusal(refusal("error_already.processing", "Bekleyin"))).toBe(false)
    expect(isRepeatRefusal(refusal("http_429", "15 dakika sonra"))).toBe(false)
  })

  it("refuses a line that is no whole kuruş, a price of 0 or a negative stock (D2)", async () => {
    const sends = fake.stock.sent.length
    for (const bad of [
      { ...item("B-6"), quantity: -1 },
      { ...item("B-6"), quantity: 1.5 },
      { ...item("B-6"), salePrice: 0 },
      { ...item("B-6"), salePrice: 100.5 },
    ]) {
      await expect(adapter().pushStockPrice?.(market, [bad])).rejects.toThrow(/trendyol/)
    }
    expect(fake.stock.sent.length).toBe(sends)
  })
})
