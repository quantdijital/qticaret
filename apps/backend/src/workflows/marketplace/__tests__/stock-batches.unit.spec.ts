import type { MarketplaceAdapter } from "../../../lib/marketplaces/adapter"
import { refusedHash } from "../../../lib/marketplaces/stock-price"
import type { PriceInForce } from "../stock-history"
import { readStockBatches } from "../stock-batches"

/**
 * PR #645 verification: a line the batch refuses later gets back the
 * stock and price that stood before it, and its price never enters the
 * history; an accepted line's price does, on the day it was sent.
 */

const service = {
  listMarketplaceListings: jest.fn(),
  settleStockBatch: jest.fn<
    Promise<string[]>,
    [string, ({ id: string } & Record<string, unknown>)[]]
  >(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))
jest.mock("../issues", () => ({ reportIssues: jest.fn() }))
const prices = jest.fn<Promise<void>, [unknown, unknown, PriceInForce[]]>()
jest.mock("../stock-history", () => ({
  recordPricesInForce: (...args: [unknown, unknown, PriceInForce[]]) => prices(...args),
}))

const at = new Date("2026-12-20T10:00:00Z")
const sentAt = new Date("2026-12-20T09:58:00Z")
const row = (id: string, key: string) => ({
  id,
  variant_id: `variant_${id}`,
  remote_key: key,
  stock_batch_ref: "batch-1",
  stock_sent_at: sentAt,
  stock_price_hash: `hash-${id}`,
  last_sent_price: "15000",
  stock_prev_stock: 4,
  stock_prev_price: "10000",
})

const adapterWith = (items: { key: string; ok: boolean }[]) =>
  ({
    pollStockPrice: jest.fn(() =>
      Promise.resolve({
        done: true,
        items: items.map((item) => ({
          ...item,
          issues: item.ok ? [] : [{ code: "unknown", transient: false, text: "Ret" }],
        })),
      })
    ),
  }) as unknown as MarketplaceAdapter

beforeEach(() => {
  jest.clearAllMocks()
  prices.mockResolvedValue()
  service.settleStockBatch.mockImplementation((_ref, updates) =>
    Promise.resolve(updates.map((update) => update.id))
  )
})

it("puts back a refused line's stock and price, and records only the accepted price", async () => {
  service.listMarketplaceListings.mockResolvedValue([row("a", "A"), row("b", "B")])
  const result = await readStockBatches(
    { resolve: jest.fn() },
    "trendyol",
    adapterWith([
      { key: "A", ok: false },
      { key: "B", ok: true },
    ]),
    at
  )
  expect(result).toEqual({ refused: 1 })
  const [, updates] = service.settleStockBatch.mock.calls[0] ?? ["", []]
  const cleared = { stock_batch_ref: null, stock_prev_stock: null, stock_prev_price: null }
  expect(updates).toEqual([
    {
      id: "a",
      ...cleared,
      stock_price_hash: refusedHash("hash-a"),
      last_sent_stock: 4,
      last_sent_price: 10_000,
    },
    { id: "b", ...cleared },
  ])
  expect(prices.mock.calls[0]?.[2]).toEqual([
    { listing_id: "b", day: "2026-12-20", price: 15_000, before: 10_000 },
  ])
})

it("gives a first send refused no price at all (nothing stood before)", async () => {
  service.listMarketplaceListings.mockResolvedValue([
    { ...row("c", "C"), stock_prev_stock: null, stock_prev_price: null },
  ])
  await readStockBatches(
    { resolve: jest.fn() },
    "trendyol",
    adapterWith([{ key: "C", ok: false }]),
    at
  )
  const [, updates] = service.settleStockBatch.mock.calls[0] ?? ["", []]
  expect(updates[0]).toMatchObject({ last_sent_stock: null, last_sent_price: null })
  expect(prices.mock.calls[0]?.[2]).toEqual([])
})

it("reads each batch whole, after finding the batches from the sent lines (PR #645 D4)", async () => {
  // Two batches; the scan of sent lines sees batch-2 only by one of its lines
  const lines = [
    { ...row("a", "A"), stock_batch_ref: "batch-1" },
    { ...row("b", "B"), stock_batch_ref: "batch-2" },
    { ...row("c", "C"), stock_batch_ref: "batch-2" },
  ]
  service.listMarketplaceListings.mockImplementation((filter: { stock_batch_ref: unknown }) =>
    Promise.resolve(
      typeof filter.stock_batch_ref === "string"
        ? lines.filter((line) => line.stock_batch_ref === filter.stock_batch_ref)
        : lines.slice(0, 2)
    )
  )
  const adapter = adapterWith([
    { key: "A", ok: true },
    { key: "B", ok: true },
    { key: "C", ok: false },
  ])
  const poll = (adapter as unknown as { pollStockPrice: jest.Mock }).pollStockPrice
  const result = await readStockBatches({ resolve: jest.fn() }, "trendyol", adapter, at)
  expect(poll).toHaveBeenCalledTimes(2)
  expect(result).toEqual({ refused: 1 })
  const second = service.settleStockBatch.mock.calls[1]?.[1] ?? []
  expect(second.map((update) => update.id)).toEqual(["b", "c"])
})

it("settles only the lines still in the batch; a line a newer batch took is left (PR #655 low)", async () => {
  service.listMarketplaceListings.mockResolvedValue([row("a", "A"), row("b", "B")])
  // "b" was sent again in a newer batch between the read and the settle
  service.settleStockBatch.mockResolvedValue(["a"])
  await readStockBatches(
    { resolve: jest.fn() },
    "trendyol",
    adapterWith([
      { key: "A", ok: true },
      { key: "B", ok: true },
    ]),
    at
  )
  expect(service.settleStockBatch.mock.calls[0]?.[0]).toBe("batch-1")
  expect(prices.mock.calls[0]?.[2].map((price) => price.listing_id)).toEqual(["a"])
})
