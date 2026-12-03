import type { MarketplaceAdapter, StockPriceResult } from "../../../lib/marketplaces/adapter"
import type { PriceInForce } from "../stock-history"
import { sendLines } from "../stock-send"
import type { Outgoing } from "../stock-send"

/**
 * PR #645 verification: a line sent in a batch keeps what stood before it
 * beside the batch and writes no history until the batch accepts it; a
 * repeat already there is in force at once.
 */

jest.mock("../core", () => ({ noteCallFailed: jest.fn(), noteCallWorked: jest.fn() }))
jest.mock("../issues", () => ({ reportIssues: jest.fn() }))
const service = {
  updateMarketplaceListings: jest.fn<Promise<void>, [Record<string, unknown>[]]>(),
  resolveIssues: jest.fn(),
  recordIssues: jest.fn(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))
const prices = jest.fn<Promise<void>, [unknown, unknown, PriceInForce[]]>()
jest.mock("../stock-history", () => ({
  recordPricesInForce: (...args: [unknown, unknown, PriceInForce[]]) => prices(...args),
}))

const at = new Date("2026-12-20T10:00:00Z")
const line: Outgoing = {
  listing: {
    id: "mpl_1",
    variant_id: "variant_1",
    remote_key: "B-1",
    status: "active",
    stock_price_hash: "old",
    last_sent_price: 10_000,
    last_sent_stock: 4,
    price_override: null,
    marketplace_prices: null,
    zero_guard: false,
  },
  values: { quantity: 3, salePrice: 15_000, listPrice: 15_000, currency: "TRY" },
  hash: "new",
  capped: null,
}
const send = (result: StockPriceResult) =>
  sendLines(
    {
      container: { resolve: jest.fn() },
      channel: "trendyol",
      adapter: {
        pushStockPrice: jest.fn(() => Promise.resolve(result)),
      } as unknown as MarketplaceAdapter,
      at,
      today: "2026-12-20",
    },
    [line]
  )

beforeEach(() => {
  jest.clearAllMocks()
  prices.mockResolvedValue()
})

it("keeps what stood before beside the batch, and writes no history yet", async () => {
  await send({ ref: "batch-1", failed: [] })
  expect(service.updateMarketplaceListings.mock.calls[0]?.[0]).toEqual([
    expect.objectContaining({
      id: "mpl_1",
      last_sent_price: 15_000,
      stock_batch_ref: "batch-1",
      stock_prev_stock: 4,
      stock_prev_price: 10_000,
    }),
  ])
  expect(prices).not.toHaveBeenCalled()
})

it("writes the history at once for a repeat already in force", async () => {
  await send({ ref: null, failed: [], alreadySent: true })
  expect(service.updateMarketplaceListings.mock.calls[0]?.[0]).toEqual([
    expect.objectContaining({ stock_batch_ref: null, stock_prev_price: null }),
  ])
  expect(prices.mock.calls[0]?.[2]).toEqual([
    { listing_id: "mpl_1", day: "2026-12-20", price: 15_000, before: 10_000 },
  ])
})
