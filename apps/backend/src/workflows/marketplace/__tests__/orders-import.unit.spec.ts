import type { RemoteOrder } from "../../../lib/marketplaces/adapter"
import type { OrderContext } from "../orders-import"
import { importOrder } from "../orders-import"
import type { OrderRow } from "../orders-rows"

/**
 * One import as the PR #644 review asked (C1, O5): an order already bound
 * to the row is bound again, never placed twice; once bound, a failure to
 * note its issues undoes nothing; money that cannot be places nothing.
 */

const run = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../orders-workflow", () => ({
  importMarketplaceOrderWorkflow: () => ({ run }),
}))
const writePackages = jest.fn<Promise<unknown>, unknown[]>(() => Promise.resolve(new Map()))
jest.mock("../orders-rows", () => ({
  writePackages: (...args: unknown[]) => writePackages(...args),
}))
const reportIssues = jest.fn<Promise<unknown>, unknown[]>(() => Promise.resolve([]))
jest.mock("../issues", () => ({ reportIssues: (...args: unknown[]) => reportIssues(...args) }))
jest.mock("../orders-channel", () => ({
  ensureSalesChannel: () => Promise.resolve({ sales_channel_id: "sc_1", location_ids: ["loc_1"] }),
  regionFor: () => Promise.resolve("reg_1"),
}))
const shippingOptionId = jest.fn<Promise<string>, unknown[]>(() => Promise.resolve("so_mp"))
jest.mock("../orders-shipping", () => ({
  marketplaceShippingOptionId: (...args: unknown[]) => shippingOptionId(...args),
  marketplaceShippingMethod: (channel: string, id: string) => ({
    name: `${channel} kargo`,
    amount: 0,
    shipping_option_id: id,
    data: {},
  }),
}))
const boundLineItems = jest.fn<Promise<unknown>, unknown[]>(() =>
  Promise.resolve({ "1": "item_1" })
)
const placedOrderOf = jest.fn<Promise<string | null>, unknown[]>(() => Promise.resolve(null))
jest.mock("../orders-reads", () => ({
  ...jest.requireActual<object>("../orders-reads"),
  variantsOf: () =>
    Promise.resolve({
      vatOf: () => 20,
      summaryOf: () => ({
        product_title: "Şef",
        variant_title: null,
        variant_sku: null,
        thumbnail: null,
      }),
    }),
  boundLineItems: (...args: unknown[]) => boundLineItems(...args),
  placedOrderOf: (...args: unknown[]) => placedOrderOf(...args),
}))
const service = {
  listMarketplaceListings: jest.fn(() =>
    Promise.resolve([{ id: "l1", variant_id: "v1", product_id: "p1", remote_key: "B-1" }])
  ),
  updateMarketplaceOrders: jest.fn(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

/** A nested matcher typed unknown: no `any` in an object (lint). */
const like = (fields: object): unknown => expect.objectContaining(fields)

const context = {
  container: { resolve: jest.fn() },
  channel: "trendyol",
  listingKey: "barcode",
  at: new Date(5000),
} as unknown as OrderContext

const pkg = (marketplaceDiscount = 0): RemoteOrder => ({
  remoteOrderNumber: "900",
  remotePackageId: "p1",
  remoteStatus: "Created",
  stage: "created",
  currency: "TRY",
  total: 20_000,
  createdAt: new Date(1000),
  updatedAt: new Date(2000),
  lines: [
    {
      remoteLineId: "1",
      barcode: "B-1",
      stockCode: null,
      quantity: 1,
      unitPrice: 20_000,
      marketplaceDiscount,
    },
  ],
})

const row = (order_id: string | null): OrderRow => ({
  id: "mpord_1",
  remote_order_number: "900",
  order_id,
  state: "importing",
})

beforeEach(() => {
  jest.clearAllMocks()
  run.mockResolvedValue({
    result: { order_id: "order_new", line_items: { "1": "item_1" }, reservations: {}, short: [] },
  })
})

it("places the order with the row to bind it to, inside the workflow", async () => {
  await importOrder(context, row(null), [pkg()])
  expect(run).toHaveBeenCalledWith({
    input: like({ row_id: "mpord_1", amount: 200 }),
  })
  const [{ input }] = run.mock.calls[0] as [{ input: { order: { items: unknown[] } } }]
  expect(input.order.items[0]).toMatchObject({ product_title: "Şef" })
  expect(service.updateMarketplaceOrders).toHaveBeenCalledWith(
    expect.objectContaining({ id: "mpord_1", order_id: "order_new", state: "open" })
  )
})

it("binds an order placed before again instead of placing a second (C1)", async () => {
  await importOrder(context, row("order_1"), [pkg()])
  expect(run).not.toHaveBeenCalled()
  expect(boundLineItems).toHaveBeenCalledWith(context.container, "order_1")
  expect(writePackages).toHaveBeenCalledWith(
    context,
    "mpord_1",
    expect.any(Array),
    expect.any(Map),
    { "1": "item_1" }
  )
  expect(service.updateMarketplaceOrders).toHaveBeenCalledWith(
    expect.objectContaining({ order_id: "order_1", state: "open" })
  )
})

it("lets a binding that failed throw: the order stays on the row, nothing cancelled (C1)", async () => {
  writePackages.mockRejectedValueOnce(new Error("unique"))
  await expect(importOrder(context, row(null), [pkg()])).rejects.toThrow("unique")
  expect(run).toHaveBeenCalledTimes(1)
})

it("keeps a bound order when its issues cannot be noted (C1)", async () => {
  run.mockResolvedValue({
    result: {
      order_id: "order_new",
      line_items: { "1": "item_1" },
      reservations: {},
      short: [{ sku: "S", title: "T", short: 1, quantity: 1 }],
    },
  })
  reportIssues.mockRejectedValueOnce(new Error("redis"))
  await expect(importOrder(context, row(null), [pkg()])).resolves.toBeUndefined()
})

it("places nothing for money that cannot be, and says so (O5)", async () => {
  await importOrder(context, row(null), [pkg(-100)])
  expect(run).not.toHaveBeenCalled()
  expect(service.updateMarketplaceOrders).toHaveBeenCalledWith({
    id: "mpord_1",
    state: "unmatched",
  })
  expect(reportIssues).toHaveBeenCalledWith(context.container, "trendyol", [
    expect.objectContaining({ issue: like({ code: "state_conflict" }) }),
  ])
})

it("writes a failure's code, not its message, on the issue (D5)", async () => {
  run.mockRejectedValueOnce(Object.assign(new Error("duplicate key Ayşe"), { code: "23505" }))
  await expect(importOrder(context, row(null), [pkg()])).rejects.toThrow()
  expect(reportIssues).toHaveBeenCalledWith(context.container, "trendyol", [
    expect.objectContaining({ issue: like({ text: "23505" }) }),
  ])
})

it("binds the order a dead run placed, found by its mark, instead of a second (C1-1)", async () => {
  placedOrderOf.mockResolvedValueOnce("order_orphan")
  await importOrder(context, row(null), [pkg()], true)
  expect(placedOrderOf).toHaveBeenCalledWith(context.container, "trendyol", "900")
  expect(run).not.toHaveBeenCalled()
  expect(boundLineItems).toHaveBeenCalledWith(context.container, "order_orphan")
  expect(service.updateMarketplaceOrders).toHaveBeenCalledWith(
    expect.objectContaining({ id: "mpord_1", order_id: "order_orphan", state: "open" })
  )
  expect(reportIssues).toHaveBeenCalledWith(
    context.container,
    "trendyol",
    [expect.objectContaining({ issue: like({ code: "state_conflict" }) })],
    context.at
  )
})

it("gives the order one shipping method on the system option, at 0 (T-P7a)", async () => {
  await importOrder(context, row(null), [pkg()])
  const [{ input }] = run.mock.calls[0] as [{ input: { order: Record<string, unknown> } }]
  expect(input.order["shipping_methods"]).toEqual([
    { name: "trendyol kargo", amount: 0, shipping_option_id: "so_mp", data: {} },
  ])
})

it("places the order without a method when the option cannot be made, and says so", async () => {
  shippingOptionId.mockRejectedValueOnce(new Error("shipping.setup_incomplete"))
  await importOrder(context, row(null), [pkg()])
  const [{ input }] = run.mock.calls[0] as [{ input: { order: Record<string, unknown> } }]
  expect(input.order["shipping_methods"]).toBeUndefined()
  expect(reportIssues).toHaveBeenCalledWith(
    context.container,
    "trendyol",
    [expect.objectContaining({ subject_id: "900", issue: like({ code: "state_conflict" }) })],
    context.at
  )
})

it("looks for a placed order only after a failed or dead import (delta D6)", async () => {
  await importOrder(context, row("order_1"), [pkg()], true)
  await importOrder(context, row(null), [pkg()])
  expect(placedOrderOf).not.toHaveBeenCalled()
})
