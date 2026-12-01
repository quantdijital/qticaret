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
  listMarketplaceOrders: jest.fn((): Promise<{ remote_order_number: string }[]> =>
    Promise.resolve([])
  ),
  updateMarketplaceChannels: jest.fn(),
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
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  expect(seen).toEqual(["read 0", "apply 1", "read 1", "apply 2"])
  expect(windowEnd()).toBe(AT)
})

it("reads again what a window still cut after the last pass left (O4)", async () => {
  let changed = AT - 5 * 60_000
  const adapter = adapterOf(() => {
    changed += 1
    return { items: [pkg(String(changed), changed)], truncated: true }
  })
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  expect(windowEnd()).toBe(changed)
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
  // The first page in time, the second past the deadline
  now.mockImplementation(() => (calls++ < 2 ? 0 : 10 * 60_000))
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT), 60_000)
  now.mockRestore()
  expect(applyOrder).toHaveBeenCalledTimes(1)
  expect(windowEnd()).toBe(AT - 2000)
})

it("reads a pending order again with every package of it (O1)", async () => {
  service.listMarketplaceOrders.mockResolvedValueOnce([{ remote_order_number: "900" }])
  const split = [pkg("900", AT - 3000, "p2"), pkg("900", AT - 4000, "p1")]
  const getOrderPackages = jest.fn(() => Promise.resolve(split))
  const adapter = adapterOf(() => ({ items: [], truncated: false }), { getOrderPackages })
  await pollOrders({ resolve: jest.fn() }, "trendyol", adapter, new Date(AT))
  expect(service.listMarketplaceOrders).toHaveBeenCalledWith(
    expect.objectContaining({ state: ["unmatched", "failed"] }),
    expect.anything()
  )
  expect(applyOrder).toHaveBeenCalledWith(expect.anything(), split)
})
