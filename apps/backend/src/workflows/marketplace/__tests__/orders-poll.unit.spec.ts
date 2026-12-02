import type { MarketplaceAdapter, RemoteOrder } from "../../../lib/marketplaces/adapter"
import { pollOrders } from "../orders-poll"

/**
 * The poll as the PR #644 review asked: pages applied one by one (D4), a
 * window still cut after the last pass read again (O4), a run that stops
 * past its budget (C2), a pending order read again whole (O1).
 */

const applyOrder = jest.fn<Promise<void>, [unknown, RemoteOrder[]]>(() => Promise.resolve())
jest.mock("../orders-sync", () => ({
  applyOrder: (context: unknown, packages: RemoteOrder[]) => applyOrder(context, packages),
}))
jest.mock("../core", () => ({
  noteCallFailed: jest.fn(),
  noteCallWorked: jest.fn(),
}))
jest.mock("../issues", () => ({ reportIssues: jest.fn() }))
const service = {
  listMarketplaceChannels: jest.fn(() =>
    Promise.resolve([{ id: "mpch_1", last_order_window_end: new Date(AT - 60_000) }])
  ),
  ordersToRetry: jest.fn(
    (): Promise<{ id: string; remote_order_number: string; state: string }[]> => Promise.resolve([])
  ),
  updateMarketplaceChannels: jest.fn(),
  noteOrderAttempt: jest.fn(() => Promise.resolve(1)),
  listAndCountMarketplacePackages: jest.fn(() => Promise.resolve([[], 0])),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const AT = 10_000_000_000

const pkg = (number: string, changed: number, id = number): RemoteOrder => ({
  remoteOrderNumber: number,
  remotePackageId: id,
  remoteStatus: "Created",
  stage: "created",
  currency: "TRY",
  total: 100,
  createdAt: new Date(changed),
  updatedAt: new Date(changed),
  lines: [],
})

function adapterOf(
  pages: (window: { since: Date; cursor?: string }) => {
    items: RemoteOrder[]
    cursor?: string
    truncated: boolean
  },
  extra: Partial<MarketplaceAdapter> = {}
) {
  return {
    capabilities: () => ({ listingKey: "barcode", orderHistoryDays: 30 }),
    fetchOrders: jest.fn((_market: unknown, window: { since: Date; cursor?: string }) =>
      Promise.resolve(pages(window))
    ),
    ...extra,
  } as unknown as MarketplaceAdapter
}

const windowEnd = () =>
  (
    service.updateMarketplaceChannels.mock.calls[0] as unknown as [{ last_order_window_end: Date }]
  )[0].last_order_window_end.getTime()

beforeEach(() => {
  jest.clearAllMocks()
})

it("applies a page before it reads the next (D4)", async () => {
  const seen: string[] = []
  applyOrder.mockImplementation((_c, packages) => {
    seen.push(`apply ${packages[0]?.remoteOrderNumber ?? ""}`)
    return Promise.resolve()
  })
  const adapter = adapterOf(({ cursor }) => {
    seen.push(`read ${cursor ?? "0"}`)
    return cursor
      ? { items: [pkg("2", AT - 1000)], truncated: false }
      : { items: [pkg("1", AT - 2000)], cursor: "1", truncated: false }
  })
  const whole = await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  expect(seen).toEqual(["read 0", "apply 1", "read 1", "apply 2"])
  expect(whole.complete).toBe(true)
  expect(windowEnd()).toBe(AT)
})

it("reads again what a window still cut after the last pass left (O4)", async () => {
  let changed = AT - 5 * 60_000
  const adapter = adapterOf(() => {
    changed += 1
    return { items: [pkg(String(changed), changed)], truncated: true }
  })
  const cut = await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  expect(windowEnd()).toBe(changed)
  // A stock send waits for a whole read (PR #645 O1)
  expect(cut.complete).toBe(false)
  expect(windowEnd()).toBeLessThan(AT)
})

it("starts no order past its budget and reads on from the last applied next time (C2)", async () => {
  const adapter = adapterOf(({ cursor }) =>
    cursor
      ? { items: [pkg("2", AT - 1000)], truncated: false }
      : { items: [pkg("1", AT - 2000)], cursor: "1", truncated: false }
  )
  const now = jest.spyOn(Date, "now")
  let calls = 0
  // The first page and its order in time, the second page past the deadline
  now.mockImplementation(() => (calls++ < 3 ? 0 : 10 * 60_000))
  const stopped = await pollOrders(
    { resolve: jest.fn() },
    "trendyol",
    adapter,
    new Date(AT),
    60_000
  )
  now.mockRestore()
  expect(applyOrder).toHaveBeenCalledTimes(1)
  expect(windowEnd()).toBe(AT - 2000)
  expect(stopped.complete).toBe(false)
})

it("reads a pending order again with every package of it (O1)", async () => {
  service.ordersToRetry.mockResolvedValueOnce([
    { id: "mpord_1", remote_order_number: "900", state: "unmatched" },
  ])
  const split = [pkg("900", AT - 3000, "p2"), pkg("900", AT - 4000, "p1")]
  const getOrderPackages = jest.fn(() => Promise.resolve(split))
  const adapter = adapterOf(() => ({ items: [], truncated: false }), { getOrderPackages })
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  expect(applyOrder).toHaveBeenCalledWith(expect.anything(), split)
  expect(service.noteOrderAttempt).not.toHaveBeenCalled()
})

it("asks for a dead run's import too, and failed ones with attempts left (C1-2)", async () => {
  const before = Date.now()
  const adapter = adapterOf(() => ({ items: [], truncated: false }), {
    getOrderPackages: jest.fn(() => Promise.resolve([])),
  })
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  const [channel, options] = service.ordersToRetry.mock.calls[0] as unknown as [
    string,
    { staleBefore: Date; maxAttempts: number; take: number },
  ]
  expect(channel).toBe("trendyol")
  expect(options.maxAttempts).toBe(10)
  // Fifteen minutes before the moment it was asked, between the two readings of the clock
  const stale = options.staleBefore.getTime()
  expect(stale).toBeGreaterThanOrEqual(before - 15 * 60_000)
  expect(stale).toBeLessThanOrEqual(Date.now() - 15 * 60_000)
})

it("counts an empty read so the list moves on past it (low)", async () => {
  service.ordersToRetry.mockResolvedValueOnce([
    { id: "mpord_1", remote_order_number: "900", state: "unmatched" },
  ])
  const adapter = adapterOf(() => ({ items: [], truncated: false }), {
    getOrderPackages: jest.fn(() => Promise.resolve([])),
  })
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  expect(applyOrder).not.toHaveBeenCalled()
  expect(service.noteOrderAttempt).toHaveBeenCalledWith("mpord_1", false)
})

it("checks its budget before each order of a page, not only each page (C2)", async () => {
  const adapter = adapterOf(() => ({
    items: [pkg("1", AT - 3000), pkg("2", AT - 2000)],
    truncated: false,
  }))
  const now = jest.spyOn(Date, "now")
  let calls = 0
  // The deadline, the page and its first order in time; the second order past it
  now.mockImplementation(() => (calls++ < 3 ? 0 : 10 * 60_000))
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT), 60_000)
  now.mockRestore()
  expect(applyOrder).toHaveBeenCalledTimes(1)
  expect(windowEnd()).toBe(AT - 3000)
})

it("marks a dead import failed when the marketplace no longer returns it (delta D4)", async () => {
  service.ordersToRetry.mockResolvedValueOnce([
    { id: "mpord_2", remote_order_number: "901", state: "importing" },
  ])
  const adapter = adapterOf(() => ({ items: [], truncated: false }), {
    getOrderPackages: jest.fn(() => Promise.resolve([])),
  })
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  expect(service.noteOrderAttempt).toHaveBeenCalledWith("mpord_2", true)
})
