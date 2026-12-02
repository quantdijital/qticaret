import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { isConflictError } from "../../../lib/errors"
import {
  MARKETPLACE_PACKAGE_ROUTES,
  isBareFulfillmentPath,
  isOrderFulfillmentPath,
} from "../marketplace-package-routes"

const isMarketplaceOrder = jest.fn<Promise<boolean>, unknown[]>(() => Promise.resolve(true))
jest.mock("../../../workflows/marketplace/orders-channel", () => ({
  isMarketplaceOrder: (...args: unknown[]) => isMarketplaceOrder(...args),
}))

/**
 * Medusa's own fulfillment doors on a marketplace order (PR #646 review
 * O1, D4): refused however the path is cased, through the order's route
 * and the bare one naming the order in its body; a parcel's sub-routes pass.
 */

const guardOf = (matcher: string) => {
  const route = MARKETPLACE_PACKAGE_ROUTES.find((each) => each.matcher === matcher)
  const guard = route?.middlewares[0]
  if (!guard) {
    throw new Error(matcher)
  }
  return guard as (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => unknown
}

const run = async (
  matcher: string,
  url: string,
  body: unknown = {},
  params: Record<string, string> = { id: "order_1" }
) => {
  const next = jest.fn()
  await guardOf(matcher)(
    { method: "POST", originalUrl: url, params, body, scope: {} } as unknown as MedusaRequest,
    {} as MedusaResponse,
    next
  )
  const [error] = next.mock.calls[0] as [unknown]
  return error
}

beforeEach(() => {
  isMarketplaceOrder.mockClear()
})

it("reads the paths without case", () => {
  expect(isOrderFulfillmentPath("/admin/orders/order_1/FULFILLMENTS")).toBe(true)
  expect(isOrderFulfillmentPath("/admin/orders/order_1/fulfillments/")).toBe(true)
  expect(isOrderFulfillmentPath("/admin/orders/order_1/fulfillments/ful_1/shipments")).toBe(false)
  expect(isBareFulfillmentPath("/ADMIN/Fulfillments")).toBe(true)
  expect(isBareFulfillmentPath("/admin/fulfillments/ful_1/cancel")).toBe(false)
})

it("refuses the order's fulfillment route however it is cased (O1)", async () => {
  const error = await run(
    "/admin/orders/:id/fulfillments",
    "/admin/orders/order_1/FulFillments?fields=id"
  )
  expect(isConflictError(error)).toBe(true)
  expect(isMarketplaceOrder).toHaveBeenCalledWith({}, "order_1")
})

it("refuses the bare fulfillment route naming a marketplace order (D4)", async () => {
  const error = await run("/admin/fulfillments", "/admin/Fulfillments", { order_id: "order_2" }, {})
  expect(isConflictError(error)).toBe(true)
  expect(isMarketplaceOrder).toHaveBeenCalledWith({}, "order_2")
})

it("lets a parcel's sub-routes and other orders through", async () => {
  expect(
    await run(
      "/admin/orders/:id/fulfillments",
      "/admin/orders/order_1/fulfillments/ful_1/shipments"
    )
  ).toBeUndefined()
  isMarketplaceOrder.mockResolvedValueOnce(false)
  expect(
    await run("/admin/orders/:id/fulfillments", "/admin/orders/order_1/fulfillments")
  ).toBeUndefined()
})
