import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { refuseForeignSalesChannel } from "../cart-sales-channel"

const refused = (body: unknown, channels: string[] | undefined, method = "POST") => {
  const next = jest.fn<undefined, [unknown?]>()
  const req = {
    method,
    body,
    ...(channels ? { publishable_key_context: { sales_channel_ids: channels } } : {}),
  }
  refuseForeignSalesChannel(req as unknown as MedusaRequest, {} as MedusaResponse, next)
  return (next.mock.calls[0]?.[0] as { safeMessage?: string } | undefined)?.safeMessage
}

describe("refuseForeignSalesChannel", () => {
  it("lets a cart stay in, or move between, its key's sales channels", () => {
    expect(refused({ sales_channel_id: "sc_web" }, ["sc_web"])).toBeUndefined()
    expect(refused({ email: "a@example.com" }, ["sc_web"])).toBeUndefined()
    expect(refused({ sales_channel_id: "sc_ty" }, ["sc_web"], "GET")).toBeUndefined()
  })

  it("refuses any other sales channel, a marketplace's included", () => {
    expect(refused({ sales_channel_id: "sc_ty" }, ["sc_web"])).toBe("cart.sales_channel_refused")
    expect(refused({ sales_channel_id: "sc_ty" }, undefined)).toBe("cart.sales_channel_refused")
    expect(refused({ sales_channel_id: 1 }, ["sc_web"])).toBe("cart.sales_channel_refused")
  })
})
