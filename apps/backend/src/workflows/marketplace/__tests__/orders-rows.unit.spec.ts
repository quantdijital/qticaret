import type { OrderContext } from "../orders-import"
import { releaseLine } from "../orders-rows"
import type { LineRow } from "../orders-rows"

/** A hold of a variant made of several inventory items lets every one of them go (review O2). */

const updateMarketplaceOrderLines = jest.fn()
jest.mock("../listings-context", () => ({ marketplaceOf: () => ({ updateMarketplaceOrderLines }) }))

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
