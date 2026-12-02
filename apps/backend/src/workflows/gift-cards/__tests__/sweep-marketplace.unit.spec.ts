import { Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { sweepGiftCards } from "../issue-and-send"

/** The hourly sweep issues no card for a gift a marketplace sold (PR #644 review O8). */

jest.mock("../gift-products", () => ({
  allGiftProducts: () => Promise.resolve(new Set(["prod_gift"])),
  giftProductsAmong: () => Promise.resolve(new Set(["prod_gift"])),
}))
const skips = jest.fn<Promise<boolean>, [unknown, string, string]>()
jest.mock("../../marketplace/orders-channel", () => ({
  skipsMarketplaceOrder: (container: unknown, subscriber: string, id: string) =>
    skips(container, subscriber, id),
}))
const issue = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../issue-gift-cards", () => ({
  issueGiftCardsWorkflow: () => ({ run: (...args: unknown[]) => issue(...args) }),
}))

function containerOf() {
  const graph = jest.fn(({ entity }: { entity: string }) =>
    Promise.resolve({
      data:
        entity === "payment"
          ? [{ payment_collection: { order: { id: "order_1" } } }]
          : [{ id: "order_1", items: [{ product_id: "prod_gift" }] }],
    })
  )
  const payments = {
    listCaptures: jest.fn(() => Promise.resolve([{ id: "capt_1", payment_id: "pay_1" }])),
  }
  return {
    resolve: (key: string) => (key === Modules.PAYMENT ? payments : { graph }),
  } as unknown as MedusaContainer
}

it("leaves a marketplace order's gift line alone", async () => {
  skips.mockResolvedValue(true)
  const container = containerOf()
  expect(await sweepGiftCards(container, new Date())).toEqual({ orders: 0, issued: 0, failed: 0 })
  expect(skips).toHaveBeenCalledWith(container, "gift-card-issue", "order_1")
  expect(issue).not.toHaveBeenCalled()
})

it("still sweeps our own orders", async () => {
  skips.mockResolvedValue(false)
  const swept = await sweepGiftCards(containerOf(), new Date())
  expect(swept.orders).toBe(1)
})
