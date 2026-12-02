import type { MarketplaceAdapter, RemoteOrder } from "../../../lib/marketplaces/adapter"
import { pollOrders } from "../orders-poll"
import { OPEN_REFRESH_TAKE, refreshOpenOrders } from "../orders-refresh"
import type { OrderContext } from "../orders-import"

/**
 * PR #652 review O3: on a channel whose list does not filter by the last
 * change, the open orders are read again one by one, a slice a run; a cut
 * window read whole moves the next pass to the cut, not a day at a time.
 */

const applyOrder = jest.fn<Promise<void>, [unknown, RemoteOrder[]]>(() => Promise.resolve())
jest.mock("../orders-sync", () => ({
  applyOrder: (context: unknown, packages: RemoteOrder[]) => applyOrder(context, packages),
}))
jest.mock("../core", () => ({ noteCallFailed: jest.fn(), noteCallWorked: jest.fn() }))
jest.mock("../issues", () => ({ reportIssues: jest.fn() }))

const AT = 10_000_000_000
const DAY = 24 * 60 * 60 * 1000

const packages = Array.from({ length: 30 }, (_, index) => ({
  id: `mppkg_${String(index)}`,
  marketplace_order_id: `mpord_${String(index)}`,
}))
const service = {
  listMarketplaceChannels: jest.fn(() =>
    Promise.resolve([{ id: "mpch_1", last_order_window_end: new Date(AT - 40 * DAY) }])
  ),
  ordersToRetry: jest.fn(() => Promise.resolve([])),
  updateMarketplaceChannels: jest.fn(),
  listAndCountMarketplacePackages: jest.fn(() => Promise.resolve([[], packages.length])),
  listMarketplacePackages: jest.fn((_filters: unknown, config: { skip: number; take: number }) =>
    Promise.resolve(packages.slice(config.skip, config.skip + config.take))
  ),
  listMarketplaceOrders: jest.fn((filters: { id: string[] }) =>
    Promise.resolve(
      filters.id.map((id) => ({ id, remote_order_number: id.replace("mpord_", "N") }))
    )
  ),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const pkg = (number: string): RemoteOrder => ({
  remoteOrderNumber: number,
  remotePackageId: number,
  remoteStatus: "Cancelled",
  stage: "cancelled",
  currency: "TRY",
  total: 100,
  createdAt: new Date(AT - DAY),
  updatedAt: new Date(AT - DAY),
  lines: [],
})

/** An override may also take a read away (`undefined`), as a channel without it. */
type AdapterOverrides = { [K in keyof MarketplaceAdapter]?: MarketplaceAdapter[K] | undefined }

const adapterOf = (byUpdate: boolean, extra: AdapterOverrides = {}) =>
  ({
    capabilities: () => ({
      listingKey: "stock_code",
      orderHistoryDays: 15,
      orderQueryByUpdate: byUpdate,
    }),
    getOrderPackages: jest.fn((_market: unknown, number: string) => Promise.resolve([pkg(number)])),
    ...extra,
  }) as unknown as MarketplaceAdapter

const context = (at: number) =>
  ({
    container: {},
    channel: "n11",
    listingKey: "stock_code",
    at: new Date(at),
  }) as unknown as OrderContext

beforeEach(() => {
  jest.clearAllMocks()
})

it("reads a slice of the open orders again and applies what N11 says now", async () => {
  const adapter = adapterOf(false)
  const result = { failed: 0 }
  const read = await refreshOpenOrders(context(0), adapter, Date.now() + 60_000, result)
  expect(read).toBe(OPEN_REFRESH_TAKE)
  expect(applyOrder).toHaveBeenCalledTimes(OPEN_REFRESH_TAKE)
  expect(applyOrder.mock.calls[0]?.[1][0]?.stage).toBe("cancelled")
  // The next round reads the next slice, wrapping round the open list
  applyOrder.mockClear()
  await refreshOpenOrders(context(5 * 60 * 1000), adapter, Date.now() + 60_000, result)
  const numbers = applyOrder.mock.calls.map((call) => call[1][0]?.remoteOrderNumber)
  expect(numbers[0]).toBe("N20")
  expect(numbers).toHaveLength(10)
})

it("leaves a channel that lists by the last change, and one without the read, alone", async () => {
  const result = { failed: 0 }
  expect(await refreshOpenOrders(context(0), adapterOf(true), Date.now() + 1, result)).toBe(0)
  expect(
    await refreshOpenOrders(
      context(0),
      adapterOf(false, { getOrderPackages: undefined }),
      Date.now() + 1,
      result
    )
  ).toBe(0)
  expect(service.listMarketplacePackages).not.toHaveBeenCalled()
})

it("counts a failed read and goes on", async () => {
  const failing = jest.fn(() => Promise.reject(new Error("down")))
  const result = { failed: 0 }
  await refreshOpenOrders(
    context(0),
    adapterOf(false, { getOrderPackages: failing }),
    Date.now() + 60_000,
    result
  )
  expect(result.failed).toBe(OPEN_REFRESH_TAKE)
})

it("moves the next pass to where a cut window was read whole", async () => {
  const seen: number[] = []
  const adapter = adapterOf(false, {
    getOrderPackages: undefined,
    // A month's reach, so the gap is longer than one 15-day window
    capabilities: () =>
      ({ listingKey: "stock_code", orderHistoryDays: 30, orderQueryByUpdate: false }) as never,
    fetchOrders: jest.fn((_market: unknown, window: { since: Date }) => {
      seen.push(window.since.getTime())
      const end = window.since.getTime() + 15 * DAY
      return Promise.resolve(
        end < AT
          ? { items: [], truncated: true, readUntil: new Date(end) }
          : { items: [], truncated: false }
      )
    }),
  })
  await pollOrders({} as never, "n11", adapter, new Date(AT))
  // From the 15-day floor: one cut window, then the rest (not a day at a time)
  expect(seen).toHaveLength(2)
  expect((seen[1] ?? 0) - (seen[0] ?? 0)).toBe(15 * DAY)
})
