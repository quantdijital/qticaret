import type { MarketplaceAdapter } from "../../../lib/marketplaces/adapter"
import { runStockPrice, STOCK_SEND_BUDGET_MS } from "../stock-run"

/**
 * The PR #645 review: no stock goes after an order read that is not whole
 * (O1); the send has a time budget, and a zeroing cut by it is not marked
 * done (D3).
 */

const poll = jest.fn()
jest.mock("../orders-poll", () => ({ pollOrders: () => poll() as unknown }))
jest.mock("../locks", () => ({
  underChannelLock: (_c: unknown, _ch: unknown, _k: unknown, work: () => Promise<unknown>) =>
    work(),
}))
const batches = jest.fn(() => Promise.resolve({ refused: 0 }))
jest.mock("../stock-batches", () => ({ readStockBatches: () => batches() }))
const sync = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../stock-sync", () => ({
  syncStockPrice: (...args: unknown[]) => sync(...args),
}))
const service = {
  listMarketplaceChannels: jest.fn(),
  updateMarketplaceChannels: jest.fn<Promise<void>, [Record<string, unknown>]>(),
  updateMarketplaceListings: jest.fn(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const adapter = { pushStockPrice: jest.fn() } as unknown as MarketplaceAdapter
const at = new Date("2026-12-20T10:00:00Z")
const done = { sent: 1, failed: 0, unchanged: 0, invalid: 0, capped: 0, deferred: 0 }
const run = () => runStockPrice({ resolve: jest.fn() }, "trendyol", adapter, "on", at)
const channelIs = (state: string, stock_halt: string | null = null) =>
  service.listMarketplaceChannels.mockResolvedValue([{ id: "mpch_1", state, stock_halt }])
const channelUpdates = () => service.updateMarketplaceChannels.mock.calls.map((call) => call[0])

beforeEach(() => {
  jest.clearAllMocks()
  sync.mockResolvedValue(done)
})

it("sends no stock after a cut or failed order read, and comes back in a minute (O1)", async () => {
  channelIs("active")
  for (const read of [
    { packages: 3, orders: 2, failed: 0, complete: false },
    { packages: 3, orders: 2, failed: 1, complete: false },
  ]) {
    poll.mockResolvedValueOnce(read)
    expect((await run()).outcome).toBe("held")
  }
  expect(sync).not.toHaveBeenCalled()
  expect(channelUpdates().at(-1)).toEqual({ id: "mpch_1", stock_dirty_at: at })
})

it("sends once the read is whole, within the send budget (D3)", async () => {
  channelIs("active")
  poll.mockResolvedValue({ packages: 0, orders: 0, failed: 0, complete: true })
  const before = Date.now()
  expect((await run()).outcome).toBe("sent")
  const options = sync.mock.calls[0]?.[3] as { deadline: number }
  expect(options.deadline).toBeGreaterThanOrEqual(before + STOCK_SEND_BUDGET_MS)
  expect(options.deadline).toBeLessThanOrEqual(Date.now() + STOCK_SEND_BUDGET_MS)
})

it("marks a channel zeroed only once every line went (D3)", async () => {
  channelIs("paused_zero")
  sync.mockResolvedValueOnce({ ...done, deferred: 1000 })
  expect((await run()).outcome).toBe("zeroed")
  expect(channelUpdates().at(-1)).not.toHaveProperty("stock_halt")
  sync.mockResolvedValueOnce(done)
  await run()
  expect(channelUpdates().at(-1)).toMatchObject({ stock_halt: "zeroed" })
  expect(poll).not.toHaveBeenCalled()
})

it("zeroes again when a zero line was refused since, the halt lifted first (verification)", async () => {
  channelIs("paused_zero", "zeroed")
  expect((await run()).outcome).toBe("zeroed")
  expect(sync).not.toHaveBeenCalled()

  batches.mockResolvedValueOnce({ refused: 2 })
  expect((await run()).outcome).toBe("zeroed")
  expect(channelUpdates()).toContainEqual({ id: "mpch_1", stock_halt: null })
  expect(sync).toHaveBeenCalledWith(
    expect.anything(),
    "trendyol",
    adapter,
    expect.objectContaining({ zero: true })
  )
  expect(channelUpdates().at(-1)).toMatchObject({ stock_halt: "zeroed" })
})
