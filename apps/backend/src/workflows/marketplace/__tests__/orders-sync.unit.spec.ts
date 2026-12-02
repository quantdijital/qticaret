import type { RemoteOrder } from "../../../lib/marketplaces/adapter"
import type { OrderContext } from "../orders-import"
import { applyOrder } from "../orders-sync"

/**
 * One order's state as the PR #644 review asked (C1, C2, O2, O3): a failed
 * import keeps its row, an awaiting row is imported by one run only, a hold
 * that fails lets its reservations go, a status word we do not know moves
 * nothing.
 */

const importOrder = jest.fn<Promise<void>, unknown[]>()
jest.mock("../orders-import", () => ({
  ...jest.requireActual<object>("../orders-import"),
  importOrder: (...args: unknown[]) => importOrder(...args),
  listingsFor: () => Promise.resolve(new Map([["B-1", { id: "l1", variant_id: "v1" }]])),
}))
const reportIssues = jest.fn<Promise<unknown>, unknown[]>(() => Promise.resolve([]))
jest.mock("../issues", () => ({ reportIssues: (...args: unknown[]) => reportIssues(...args) }))
const writePackages = jest.fn<Promise<unknown>, unknown[]>(() => Promise.resolve(new Map()))
const lineRowsOf = jest.fn<Promise<unknown[]>, unknown[]>(() => Promise.resolve([]))
const releaseLine = jest.fn<Promise<void>, unknown[]>()
const cancelRun = jest.fn<Promise<unknown>, unknown[]>(() => Promise.resolve({}))
jest.mock("@medusajs/medusa/core-flows", () => ({
  ...jest.requireActual<object>("@medusajs/medusa/core-flows"),
  cancelOrderWorkflow: () => ({ run: (...args: unknown[]) => cancelRun(...args) }),
}))
jest.mock("../orders-rows", () => ({
  writePackages: (...args: unknown[]) => writePackages(...args),
  packageRowsOf: () => Promise.resolve([]),
  lineRowsOf: (...args: unknown[]) => lineRowsOf(...args),
  releaseLine: (...args: unknown[]) => releaseLine(...args),
}))
const orderGraph = jest.fn(() => Promise.resolve({ data: [{ id: "order_1", status: "pending" }] }))
const placedOrderOf = jest.fn<Promise<string | null>, unknown[]>(() => Promise.resolve(null))
jest.mock("../orders-reads", () => ({
  ...jest.requireActual<object>("../orders-reads"),
  placedOrderOf: (...args: unknown[]) => placedOrderOf(...args),
}))
jest.mock("../orders-channel", () => ({
  ensureSalesChannel: () => Promise.resolve({ sales_channel_id: "sc_1", location_ids: ["loc_1"] }),
}))
interface Made {
  reservations: string[]
}
const reserveLines = jest.fn<Promise<unknown>, [unknown, unknown, Made]>()
const undoReserve = jest.fn<Promise<void>, unknown[]>()
jest.mock("../steps/reserve-lines", () => ({
  ...jest.requireActual<object>("../steps/reserve-lines"),
  reserveLines: (container: unknown, input: unknown, made: Made) =>
    reserveLines(container, input, made),
  undoReserve: (...args: unknown[]) => undoReserve(...args),
}))

const service = {
  listMarketplaceOrders: jest.fn(),
  createMarketplaceOrders: jest.fn(),
  updateMarketplaceOrders: jest.fn(),
  deleteMarketplaceOrders: jest.fn(),
  claimOrderImport: jest.fn(),
  noteOrderAttempt: jest.fn(() => Promise.resolve(1)),
  updateMarketplaceOrderLines: jest.fn(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

/** Matchers typed unknown: a nested one is no `any` in an object (lint). */
const like = (fields: object): unknown => expect.objectContaining(fields)
const containing = (text: string): unknown => expect.stringContaining(text)

const context = {
  container: { resolve: jest.fn(() => ({ graph: orderGraph })) },
  channel: "trendyol",
  listingKey: "barcode",
  at: new Date(5000),
} as unknown as OrderContext

const pkg = (stage: RemoteOrder["stage"], remoteStatus = "Created"): RemoteOrder => ({
  remoteOrderNumber: "900",
  remotePackageId: "p1",
  remoteStatus,
  stage,
  currency: "TRY",
  total: 20_000,
  createdAt: new Date(1000),
  updatedAt: new Date(2000),
  lines: [{ remoteLineId: "1", barcode: "B-1", stockCode: null, quantity: 1, unitPrice: 20_000 }],
})

const rowIs = (row: Record<string, unknown> | null) =>
  service.listMarketplaceOrders.mockResolvedValue(row ? [row] : [])

const statesWritten = () =>
  service.updateMarketplaceOrders.mock.calls.map(([update]) => (update as { state?: string }).state)

beforeEach(() => {
  jest.clearAllMocks()
  service.createMarketplaceOrders.mockImplementation((row: Record<string, unknown>) =>
    Promise.resolve({ id: "mpord_1", order_id: null, ...row })
  )
})

describe("a failed import (C1)", () => {
  it("keeps its row as failed: never deleted, read again next time", async () => {
    rowIs(null)
    importOrder.mockRejectedValue(new Error("unique"))
    await expect(applyOrder(context, [pkg("created")])).rejects.toThrow("unique")
    expect(service.createMarketplaceOrders).toHaveBeenCalledWith(
      expect.objectContaining({ state: "importing", remote_total: 20_000 })
    )
    expect(service.deleteMarketplaceOrders).not.toHaveBeenCalled()
    expect(service.noteOrderAttempt).toHaveBeenCalledWith("mpord_1", true)
  })

  it("tells the shop once the last attempt allowed is spent", async () => {
    rowIs(null)
    importOrder.mockRejectedValue(new Error("unique"))
    service.noteOrderAttempt.mockResolvedValueOnce(10)
    await expect(applyOrder(context, [pkg("created")])).rejects.toThrow("unique")
    expect(reportIssues).toHaveBeenCalledWith(context.container, "trendyol", [
      expect.objectContaining({ issue: like({ text: containing("10 denemede") }) }),
    ])
  })

  it("imports with the order the claim hands back, not the one read before it (C1-3)", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "failed" })
    service.claimOrderImport.mockResolvedValue({ id: "mpord_1", order_id: "order_fresh" })
    importOrder.mockResolvedValue(undefined)
    await applyOrder(context, [pkg("created")])
    expect(importOrder).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ order_id: "order_fresh" }),
      expect.any(Array),
      true
    )
  })

  it("takes a failed row again and imports it, the order it bound reused", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: "order_1", state: "failed" })
    service.claimOrderImport.mockResolvedValue({ id: "mpord_1", order_id: "order_1" })
    importOrder.mockResolvedValue(undefined)
    await applyOrder(context, [pkg("created")])
    expect(importOrder).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ order_id: "order_1", state: "importing" }),
      expect.any(Array),
      true
    )
  })
})

describe("two runs on one awaiting order (C2)", () => {
  it("imports only where the claim took", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "awaiting" })
    service.claimOrderImport.mockResolvedValue(null)
    await applyOrder(context, [pkg("created")])
    expect(importOrder).not.toHaveBeenCalled()
    service.claimOrderImport.mockResolvedValue({ id: "mpord_1", order_id: null })
    await applyOrder(context, [pkg("created")])
    expect(importOrder).toHaveBeenCalledTimes(1)
    expect(service.claimOrderImport).toHaveBeenLastCalledWith("mpord_1", expect.any(Date))
  })

  it("leaves a row another run is importing alone while its packages only wait", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "importing" })
    service.claimOrderImport.mockResolvedValueOnce(null)
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(statesWritten()).toEqual([])
    expect(service.claimOrderImport).toHaveBeenCalled()
    expect(writePackages).not.toHaveBeenCalled()
  })
})

describe("a hold that fails (O2)", () => {
  it("lets what it reserved go and marks the row to be held again", async () => {
    rowIs(null)
    reserveLines.mockImplementation((_c: unknown, _i: unknown, made: Made) => {
      made.reservations.push("res_1", "res_2")
      return Promise.reject(new Error("db"))
    })
    await expect(applyOrder(context, [pkg("awaiting", "Awaiting")])).rejects.toThrow("db")
    expect(undoReserve).toHaveBeenCalledWith(context.container, {
      reservations: ["res_1", "res_2"],
      levels: [],
    })
    expect(service.noteOrderAttempt).toHaveBeenCalledWith("mpord_1", true)
  })

  it("holds a failed awaiting row again", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "failed" })
    reserveLines.mockResolvedValue({ reservations: [["res_1", "res_2"]], short: [] })
    await applyOrder(context, [pkg("awaiting", "Awaiting")])
    expect(writePackages).toHaveBeenCalledWith(
      context,
      "mpord_1",
      expect.any(Array),
      expect.any(Map),
      {},
      { "1": ["res_1", "res_2"] }
    )
    expect(statesWritten()).toEqual(["awaiting"])
  })
})

describe("a status word we do not know (O3)", () => {
  it("cancels nothing and imports nothing: an issue only", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "awaiting" })
    await applyOrder(context, [pkg("unknown", "Mystery")])
    expect(statesWritten()).toEqual([])
    expect(importOrder).not.toHaveBeenCalled()
    expect(reportIssues).toHaveBeenCalledWith(context.container, "trendyol", [
      expect.objectContaining({
        issue: like({
          code: "state_conflict",
          text: containing("Mystery"),
        }),
      }),
    ])
  })

  it("opens no row for an order seen only in an unknown status", async () => {
    rowIs(null)
    await applyOrder(context, [pkg("unknown", "Mystery")])
    expect(service.createMarketplaceOrders).not.toHaveBeenCalled()
  })

  it("does not place a cancelled order live again by itself", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "cancelled" })
    await applyOrder(context, [pkg("created")])
    expect(importOrder).not.toHaveBeenCalled()
    expect(service.claimOrderImport).not.toHaveBeenCalled()
    expect(reportIssues).toHaveBeenCalledWith(context.container, "trendyol", [
      expect.objectContaining({ issue: like({ code: "state_conflict" }) }),
    ])
  })
})

describe("a bound order whose packages all close", () => {
  it("cancels the Medusa order too, not only the row", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: "order_1", state: "failed" })
    writePackages.mockResolvedValueOnce(new Map([["p1", { id: "mppkg_1" }]]))
    lineRowsOf.mockResolvedValue([
      {
        id: "mpln_1",
        marketplace_package_id: "mppkg_1",
        remote_line_id: "1",
        line_item_id: "item_1",
        reservation_ids: null,
        quantity: 1,
        cancelled_quantity: 0,
      },
    ])
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(releaseLine).toHaveBeenCalled()
    expect(cancelRun).toHaveBeenCalledWith({ input: { order_id: "order_1" } })
    expect(statesWritten()).toEqual(["cancelled"])
    lineRowsOf.mockResolvedValue([])
  })
})

describe("closing what a failed or dead import left (delta O1, O2, O3, D6)", () => {
  const closedLines = () => {
    writePackages.mockResolvedValueOnce(new Map([["p1", { id: "mppkg_1" }]]))
    lineRowsOf.mockResolvedValueOnce([
      {
        id: "mpln_1",
        marketplace_package_id: "mppkg_1",
        remote_line_id: "1",
        line_item_id: null,
        reservation_ids: null,
        quantity: 1,
        cancelled_quantity: 0,
      },
    ])
  }

  it("claims a dead import back and cancels the order it placed unbound (O1)", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "importing" })
    service.claimOrderImport.mockResolvedValue({ id: "mpord_1", order_id: null })
    placedOrderOf.mockResolvedValueOnce("order_x")
    closedLines()
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(placedOrderOf).toHaveBeenCalledWith(context.container, "trendyol", "900")
    expect(cancelRun).toHaveBeenCalledWith({ input: { order_id: "order_x" } })
    expect(service.updateMarketplaceOrders).toHaveBeenCalledWith(
      expect.objectContaining({ id: "mpord_1", state: "cancelled", order_id: "order_x" })
    )
  })

  it("closes a dead import with no order as cancelled; one still alive is left alone (O1)", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "importing" })
    service.claimOrderImport.mockResolvedValueOnce(null)
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(statesWritten()).toEqual([])
    service.claimOrderImport.mockResolvedValueOnce({ id: "mpord_1", order_id: null })
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(cancelRun).not.toHaveBeenCalled()
    expect(statesWritten()).toEqual(["cancelled"])
  })

  it("counts a dead import claimed back with nothing to place (O1)", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "importing" })
    service.claimOrderImport.mockResolvedValueOnce({ id: "mpord_1", order_id: null })
    await applyOrder(context, [pkg("unknown", "Mystery")])
    expect(service.noteOrderAttempt).toHaveBeenCalledWith("mpord_1", true)
  })

  it("looks for an order a failed row placed unbound once all closed (O2)", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "failed" })
    placedOrderOf.mockResolvedValueOnce("order_y")
    closedLines()
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(cancelRun).toHaveBeenCalledWith({ input: { order_id: "order_y" } })
  })

  it("does not look for one on a row that never tried an import (D6)", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "awaiting" })
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(placedOrderOf).not.toHaveBeenCalled()
    expect(statesWritten()).toEqual(["cancelled"])
  })

  it("writes the row only for an order already cancelled (O3)", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: "order_1", state: "open" })
    orderGraph.mockResolvedValueOnce({ data: [{ id: "order_1", status: "canceled" }] })
    closedLines()
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(cancelRun).not.toHaveBeenCalled()
    expect(statesWritten()).toEqual(["cancelled"])
  })

  it("counts a cancel that failed, says so and throws to be read again (O3, D5)", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: "order_1", state: "open" })
    cancelRun.mockRejectedValueOnce(new Error("payment"))
    closedLines()
    await expect(applyOrder(context, [pkg("cancelled", "Cancelled")])).rejects.toThrow("payment")
    expect(service.noteOrderAttempt).toHaveBeenCalledWith("mpord_1", false)
    expect(reportIssues).toHaveBeenCalledWith(context.container, "trendyol", [
      expect.objectContaining({ issue: like({ text: containing("iptal edilemedi") }) }),
    ])
    expect(statesWritten()).toEqual([])
  })
})
