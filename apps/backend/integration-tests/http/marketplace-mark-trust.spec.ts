import { randomUUID } from "node:crypto"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { isMarketplaceOrder } from "../../src/workflows/marketplace/orders-channel"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { readyCart } from "../helpers/paytr"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(180 * 1000)

const COD = "pp_cod_cod"

const MARK = { channel: "trendyol", market: "default", remote_order_number: "1" }

/** Reproduction: the marketplace order mark is metadata a storefront can set on its cart. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let shop: StockShop
    let storefront: Storefront
    let variantId: string
    let admin: { headers: Record<string, string> }

    const post = <T = unknown>(path: string, body: unknown, headers: Record<string, string>) =>
      settle(http.post<T & { message?: string }>(path, body, { headers }))
    const codCart = async () => {
      const cartId = await readyCart(getContainer(), shop, variantId)
      const changed = await post(
        `/store/carts/${cartId}`,
        { email: `alici-${randomUUID()}@example.com` },
        storefront.headers
      )
      expect(changed.status).toBe(200)
      const started = await post(
        `/store/carts/${cartId}/payment-session`,
        { provider_id: COD },
        storefront.headers
      )
      expect(started.status).toBe(200)
      return cartId
    }
    const complete = (cartId: string) =>
      post<{ type?: string; order?: { id: string } }>(
        `/store/carts/${cartId}/complete`,
        {},
        storefront.headers
      )

    beforeEach(async () => {
      const container = getContainer()
      await loadTrAddressFixture(container)
      shop = await stockShop(container)
      storefront = await createStorefront(container)
      variantId = (await stockedProduct(container, shop, `isaret-${String(Date.now())}`, 50, 120))
        .variantId
      admin = await createAdminUser(http, container)
      for (const [path, body] of [
        [
          "/admin/platform-settings/cash_on_delivery",
          {
            fee_type: "none",
            fee_value: 0,
            max_amount: 0,
            shipping_option_ids: [shop.shippingOptionId],
          },
        ],
        ["/admin/features/payments.cash_on_delivery", { enabled: true }],
      ] as const) {
        const saved = await post(path, body, admin.headers)
        expect(saved.status).toBe(200)
      }
    })

    it("reproduces: a storefront's cart mark makes its order a marketplace order", async () => {
      const cartId = await codCart()
      const marked = await post(
        `/store/carts/${cartId}`,
        { metadata: { marketplace: MARK } },
        storefront.headers
      )
      const placed = await complete(cartId)
      const orderId = placed.data.order?.id ?? ""
      const order = await getContainer()
        .resolve(Modules.ORDER)
        .retrieveOrder(orderId, { select: ["id", "metadata", "sales_channel_id"] })
      const edit = await post("/admin/order-edits", { order_id: orderId }, admin.headers)

      expect(marked.status).toBe(200)
      expect(placed.data.type).toBe("order")
      // Medusa's completion copies the cart's metadata to the order
      expect(order.metadata).toMatchObject({ marketplace: MARK })
      expect(order.sales_channel_id).toBe(storefront.salesChannelId)
      expect(await isMarketplaceOrder(getContainer(), orderId)).toBe(true)
      expect([edit.status, edit.data.message]).toEqual([409, "marketplaces.order_managed"])
    })
  },
})
