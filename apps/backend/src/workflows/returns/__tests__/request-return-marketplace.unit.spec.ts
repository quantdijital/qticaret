import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ConflictError } from "../../../lib/errors"
import { requestReturn } from "../request-return"

/** A return request is never opened on a marketplace order, whoever asks (PR #644 review O7). */

const isMarketplaceOrder = jest.fn<Promise<boolean>, [unknown, string]>()
jest.mock("../../marketplace/orders-channel", () => ({
  isMarketplaceOrder: (container: unknown, id: string) => isMarketplaceOrder(container, id),
}))

const graph = jest.fn(() =>
  Promise.resolve({ data: [{ customer_id: "cus_1", status: "pending", items: [] }] })
)
const container = {
  resolve: (key: string) => {
    if (key === Modules.LOCKING) {
      return { execute: (_key: string, run: () => Promise<unknown>) => run() }
    }
    if (key === ContainerRegistrationKeys.QUERY) {
      return { graph }
    }
    throw new Error(`unexpected ${key}`)
  },
} as unknown as MedusaContainer

it("refuses a marketplace order before anything else is read, 409", async () => {
  isMarketplaceOrder.mockResolvedValue(true)
  const refused = requestReturn(container, {
    order_id: "order_mp",
    customer_id: "cus_1",
    kind: "refund",
    items: [{ line_item_id: "item_1", quantity: 1 }],
    reason: "other",
    note: null,
  } as unknown as Parameters<typeof requestReturn>[1])
  await expect(refused).rejects.toBeInstanceOf(ConflictError)
  await expect(refused).rejects.toMatchObject({ safeMessage: "marketplaces.order_managed" })
  expect(isMarketplaceOrder).toHaveBeenCalledWith(container, "order_mp")
})
