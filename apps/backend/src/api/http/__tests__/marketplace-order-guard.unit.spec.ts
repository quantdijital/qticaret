import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ConflictError } from "../../../lib/errors"
import { MARKETPLACE_ORDER_ROUTES, refuseMarketplaceOrder } from "../marketplace-order-guard"
import { ORDER_REFUND_ROUTES } from "../order-refund-routes"
import { RETURN_ROUTES } from "../return-routes"

/** A marketplace order takes no refund, cancel, claim, exchange or return here (PR #644 review O7). */

const isMarketplaceOrder = jest.fn<Promise<boolean>, [unknown, string]>()
jest.mock("../../../workflows/marketplace/orders-channel", () => ({
  isMarketplaceOrder: (container: unknown, id: string) => isMarketplaceOrder(container, id),
}))
const orderOfPayment = jest.fn<Promise<string | null>, [unknown, string]>()
jest.mock("../../../workflows/gift-cards/issue-and-send", () => ({
  orderOfPayment: (container: unknown, id: string) => orderOfPayment(container, id),
}))

const req = (over: Partial<MedusaRequest>) =>
  ({ method: "POST", params: {}, body: {}, scope: {}, ...over }) as unknown as MedusaRequest

async function verdict(guard: ReturnType<typeof refuseMarketplaceOrder>, request: MedusaRequest) {
  const next = jest.fn<undefined, [unknown?]>()
  await guard(request, {} as MedusaResponse, next)
  return next.mock.calls[0]?.[0]
}

beforeEach(() => {
  jest.clearAllMocks()
  isMarketplaceOrder.mockImplementation((_c, id) => Promise.resolve(id === "order_mp"))
})

it("refuses a cancel or refund on a marketplace order, 409", async () => {
  const refused = await verdict(
    refuseMarketplaceOrder("order_param"),
    req({ params: { id: "order_mp" } })
  )
  expect(refused).toBeInstanceOf(ConflictError)
  expect((refused as ConflictError).safeMessage).toBe("marketplaces.order_managed")
  expect(
    await verdict(refuseMarketplaceOrder("order_param"), req({ params: { id: "order_own" } }))
  ).toBeUndefined()
})

it("finds the order of a payment refunded", async () => {
  orderOfPayment.mockResolvedValue("order_mp")
  const refused = await verdict(
    refuseMarketplaceOrder("payment_param"),
    req({ params: { id: "pay_1" } })
  )
  expect(orderOfPayment).toHaveBeenCalledWith({}, "pay_1")
  expect(refused).toBeInstanceOf(ConflictError)
})

it("reads a claim's, an exchange's or a return's order from the body, POST only", async () => {
  const guard = refuseMarketplaceOrder("body_order")
  expect(await verdict(guard, req({ body: { order_id: "order_mp" } }))).toBeInstanceOf(
    ConflictError
  )
  expect(
    await verdict(guard, req({ method: "GET", body: { order_id: "order_mp" } }))
  ).toBeUndefined()
  expect(await verdict(guard, req({ body: {} }))).toBeUndefined()
})

it("finds the order of a return request approved, received or refunded", async () => {
  const listReturnRequests = jest.fn(() => Promise.resolve([{ order_id: "order_mp" }]))
  const refused = await verdict(
    refuseMarketplaceOrder("return_request_param"),
    req({ params: { id: "retreq_1" }, scope: { resolve: () => ({ listReturnRequests }) } } as never)
  )
  expect(listReturnRequests).toHaveBeenCalledWith({ id: "retreq_1" }, expect.anything())
  expect(refused).toBeInstanceOf(ConflictError)
})

it("guards our return request routes on a marketplace order (O7)", () => {
  const guarded = (matcher: string) =>
    RETURN_ROUTES.find(
      (route) => route.matcher === matcher && route.methods[0] === "POST"
    )?.middlewares.map((middleware) => middleware.name)
  for (const matcher of [
    "/admin/orders/:id/return-requests",
    "/admin/return-requests/:id/approve",
    "/admin/return-requests/:id/receive",
    "/admin/return-requests/:id/refund",
    // T-P8 review O2: our claim's request is not rejected or taken back by hand
    "/admin/return-requests/:id/reject",
    "/admin/return-requests/:id/cancel",
  ]) {
    expect(guarded(matcher)).toContain("refuseMarketplaceOrderGuard")
  }
})

it("guards Medusa's routes and ours before anything is locked or refunded", () => {
  expect(MARKETPLACE_ORDER_ROUTES.map((route) => route.matcher)).toEqual([
    "/admin/claims",
    "/admin/exchanges",
    "/admin/returns",
    "/admin/order-edits",
    "/admin/orders/:id/credit-lines",
  ])
  const firstOf = (matcher: string) =>
    ORDER_REFUND_ROUTES.find((route) => route.matcher === matcher)?.middlewares
  expect(firstOf("/admin/orders/:id/cancel")?.[0]?.name).toBe("refuseMarketplaceOrderGuard")
  expect(firstOf("/admin/orders/:id/cancel")).toHaveLength(3)
  expect(firstOf("/admin/payments/:id/refund")).toHaveLength(2)
})
