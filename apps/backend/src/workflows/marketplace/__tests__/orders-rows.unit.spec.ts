import type { OrderContext } from "../orders-import"
import { releaseLine, writePackages } from "../orders-rows"
import type { LineRow } from "../orders-rows"

/** A hold of a variant made of several inventory items lets every one of them go (review O2). */

const updateMarketplaceOrderLines = jest.fn()
const service = {
  updateMarketplaceOrderLines,
  listMarketplacePackages: jest.fn(),
  listMarketplaceOrderLines: jest.fn(),
  updateMarketplacePackages: jest.fn(),
  createMarketplacePackages: jest.fn(),
  createMarketplaceOrderLines: jest.fn(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const inventory = {
  deleteReservationItems: jest.fn(),
  deleteReservationItemsByLineItem: jest.fn(),
}
const context = {
  container: { resolve: () => inventory },
  channel: "trendyol",
  listingKey: "barcode",
  at: new Date(0),
} as unknown as OrderContext

const line = (over: Partial<LineRow>): LineRow => ({
  id: "mpln_1",
  marketplace_package_id: "mppkg_1",
  remote_line_id: "1",
  line_item_id: null,
  reservation_ids: null,
  quantity: 1,
  cancelled_quantity: 0,
  ...over,
})

beforeEach(() => jest.clearAllMocks())

it("deletes every reservation of an awaiting hold, not only the first", async () => {
  await releaseLine(context, line({ reservation_ids: ["res_1", "res_2"] }))
  expect(inventory.deleteReservationItems).toHaveBeenCalledWith(["res_1", "res_2"])
  expect(updateMarketplaceOrderLines).toHaveBeenCalledWith({ id: "mpln_1", reservation_ids: null })
})

it("lets an order line's reservations go by its line item", async () => {
  await releaseLine(context, line({ line_item_id: "item_1" }))
  expect(inventory.deleteReservationItemsByLineItem).toHaveBeenCalledWith(["item_1"])
  expect(inventory.deleteReservationItems).not.toHaveBeenCalled()
  expect(updateMarketplaceOrderLines).not.toHaveBeenCalled()
})

it("writes a held-again line's new reservations on the line kept from before (O2)", async () => {
  service.listMarketplacePackages.mockResolvedValue([
    { id: "mppkg_1", remote_package_id: "p1", stage: "awaiting" },
  ])
  service.listMarketplaceOrderLines.mockResolvedValue([line({})])
  await writePackages(
    context,
    "mpord_1",
    [
      {
        remoteOrderNumber: "900",
        remotePackageId: "p1",
        remoteStatus: "Awaiting",
        stage: "awaiting",
        currency: "TRY",
        total: 20_000,
        createdAt: new Date(1000),
        updatedAt: new Date(2000),
        lines: [
          { remoteLineId: "1", barcode: "B-1", stockCode: null, quantity: 1, unitPrice: 20_000 },
        ],
      },
    ],
    new Map(),
    {},
    { "1": ["res_3", "res_4"] }
  )
  expect(service.createMarketplaceOrderLines).not.toHaveBeenCalled()
  expect(updateMarketplaceOrderLines).toHaveBeenCalledWith({
    id: "mpln_1",
    reservation_ids: ["res_3", "res_4"],
  })
})
