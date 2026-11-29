import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import orderExchangeRate from "../order-exchange-rate"
import { ORDER_RATE_KEY } from "../../workflows/international/cart-lock"

jest.mock("../../workflows/international/cart-lock", () => ({
  ...jest.requireActual<Record<string, unknown>>("../../workflows/international/cart-lock"),
  orderRateOf: jest.fn().mockRejectedValue(new Error("rates down")),
}))

const order = {
  id: "order_1",
  currency_code: "usd",
  created_at: "2026-11-27T10:00:00Z",
  metadata: { [ORDER_RATE_KEY]: { rate: "1" }, gift_note: "x" },
  cart: { id: "cart_1" },
}

describe("order exchange rate subscriber (security review M4)", () => {
  it("keeps the rate under the reserved prefix", () => {
    expect(ORDER_RATE_KEY.startsWith("qt_")).toBe(true)
  })

  it("drops the key when writing the rate fails", async () => {
    const updateOrders = jest.fn().mockResolvedValue(undefined)
    const services: Record<string, unknown> = {
      [ContainerRegistrationKeys.QUERY]: { graph: jest.fn().mockResolvedValue({ data: [order] }) },
      [Modules.ORDER]: { listOrders: jest.fn().mockResolvedValue([order]), updateOrders },
    }
    const container = { resolve: (key: string) => services[key] }
    await orderExchangeRate({ event: { data: { id: "order_1" } }, container } as never)
    expect(updateOrders).toHaveBeenCalledWith("order_1", { metadata: { gift_note: "x" } })
  })
})
