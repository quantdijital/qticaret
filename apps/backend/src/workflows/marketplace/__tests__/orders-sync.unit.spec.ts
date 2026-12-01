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
jest.mock("../orders-rows", () => ({
  writePackages: (...args: unknown[]) => writePackages(...args),
  packageRowsOf: () => Promise.resolve([]),
  lineRowsOf: () => Promise.resolve([]),
  releaseLine: jest.fn(),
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
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

/** Matchers typed unknown: a nested one is no `any` in an object (lint). */
const like = (fields: object): unknown => expect.objectContaining(fields)
const containing = (text: string): unknown => expect.stringContaining(text)

const context = {
  container: { resolve: jest.fn() },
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
    expect(statesWritten()).toEqual(["failed"])
  })

  it("takes a failed row again and imports it, the order it bound reused", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: "order_1", state: "failed" })
    service.claimOrderImport.mockResolvedValue(true)
    importOrder.mockResolvedValue(undefined)
    await applyOrder(context, [pkg("created")])
    expect(importOrder).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ order_id: "order_1", state: "importing" }),
      expect.any(Array)
    )
  })
})

describe("two runs on one awaiting order (C2)", () => {
  it("imports only where the claim took", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "awaiting" })
    service.claimOrderImport.mockResolvedValue(false)
    await applyOrder(context, [pkg("created")])
    expect(importOrder).not.toHaveBeenCalled()
    service.claimOrderImport.mockResolvedValue(true)
    await applyOrder(context, [pkg("created")])
    expect(importOrder).toHaveBeenCalledTimes(1)
    expect(service.claimOrderImport).toHaveBeenLastCalledWith("mpord_1", expect.any(Date))
  })

  it("leaves a row another run is importing alone while its packages only wait", async () => {
    rowIs({ id: "mpord_1", remote_order_number: "900", order_id: null, state: "importing" })
    await applyOrder(context, [pkg("cancelled", "Cancelled")])
    expect(statesWritten()).toEqual([])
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
    expect(statesWritten()).toEqual(["failed"])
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
