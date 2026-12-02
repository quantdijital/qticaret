import { randomUUID } from "node:crypto"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow, createSalesChannelsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeMail } from "@qticaret/testing"
import type { FakeMail } from "@qticaret/testing"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { placeOrder } from "../../src/scripts/seed/orders/place"
import { isMarketplaceOrder } from "../../src/workflows/marketplace/orders-channel"
import { placedOrderOf } from "../../src/workflows/marketplace/orders-reads"
import { createAdminUser } from "../helpers/admin"
import { eventually } from "../helpers/eventually"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { PAYTR_ADDRESS, readyCart } from "../helpers/paytr"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(180 * 1000)

const COD = "pp_cod_cod"
const REFUSED = "cart.metadata_reserved"

const MARK = { channel: "trendyol", market: "default", remote_order_number: "1" }

/**
 * Security review 2026-12-02 (H1): the marketplace import's order mark is
 * metadata, and Medusa's completion copies a cart's metadata to its order.
 * A storefront may not set it (nor the other plain keys the server reads
 * as facts), and an order that carries it all the same is a marketplace's
 * only in a marketplace channel's sales channel.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeMail
    let shop: StockShop
    let storefront: Storefront
    let variantId: string
    let admin: { headers: Record<string, string> }

    const post = <T = unknown>(path: string, body: unknown, headers: Record<string, string>) =>
      settle(http.post<T & { message?: string }>(path, body, { headers }))
    const storePost = <T = unknown>(path: string, body: unknown) =>
      post<T>(path, body, storefront.headers)
    const codCart = async () => {
      const cartId = await readyCart(getContainer(), shop, variantId)
      const changed = await storePost(`/store/carts/${cartId}`, {
        email: `alici-${randomUUID()}@example.com`,
      })
      expect(changed.status).toBe(200)
      const started = await storePost(`/store/carts/${cartId}/payment-session`, {
        provider_id: COD,
      })
      expect(started.status).toBe(200)
      return cartId
    }
    const marketplace = () => getContainer().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    /** Trendyol connected, its orders' own sales channel made: what the import sets up. */
    const marketplaceChannel = async () => {
      const { result } = await createSalesChannelsWorkflow(getContainer()).run({
        input: { salesChannelsData: [{ name: "Trendyol" }] },
      })
      const salesChannelId = (result[0] as { id: string }).id
      await marketplace().createMarketplaceChannels({
        channel: "trendyol",
        market: "default",
        sales_channel_id: salesChannelId,
      })
      return salesChannelId
    }

    beforeAll(async () => {
      fake = await startFakeMail()
      process.env["EMAIL_TRANSPORT"] = "mailpit"
      process.env["MAILPIT_URL"] = fake.url
      process.env["EMAIL_FROM"] = "bildirim@platform.example"
    })

    afterAll(async () => {
      for (const name of ["EMAIL_TRANSPORT", "MAILPIT_URL", "EMAIL_FROM"]) {
        Reflect.deleteProperty(process.env, name)
      }
      await fake.close()
    })

    beforeEach(async () => {
      const container = getContainer()
      await loadTrAddressFixture(container)
      shop = await stockShop(container)
      storefront = await createStorefront(container)
      variantId = (await stockedProduct(container, shop, `isaret-${String(Date.now())}`, 50, 120))
        .variantId
      admin = await createAdminUser(http, container)
      await container
        .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
        .saveSection("store", { contact_email: "destek@magaza.example" }, null)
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
        // A guest's first order above 100 TL is held for a person (adr/0044 §3)
        ["/admin/platform-settings/security", { fraud_review_score: 30, fraud_high_amount: 100 }],
      ] as const) {
        const saved = await post(path, body, admin.headers)
        expect(saved.status).toBe(200)
      }
      fake.messages.length = 0
    })

    it("refuses the server's order keys on every store route that takes metadata", async () => {
      const cartId = await codCart()
      const { data } = await settle(
        http.get<{ cart: { items: { id: string }[] } }>(`/store/carts/${cartId}`, {
          headers: storefront.headers,
        })
      )
      const lineId = data.cart.items[0]?.id ?? ""
      const answers = [
        await storePost("/store/carts", {
          region_id: shop.regionId,
          metadata: { marketplace: MARK },
        }),
        await storePost("/store/carts", {
          region_id: shop.regionId,
          items: [{ variant_id: variantId, quantity: 1, metadata: { marketplace_line_id: "1" } }],
        }),
        await storePost(`/store/carts/${cartId}`, { metadata: { marketplace: MARK } }),
        await storePost(`/store/carts/${cartId}`, { metadata: { stock_short: { lines: [] } } }),
        await storePost(`/store/carts/${cartId}`, {
          shipping_address: { ...PAYTR_ADDRESS, metadata: { marketplace: MARK } },
        }),
        await storePost(`/store/carts/${cartId}/line-items`, {
          variant_id: variantId,
          quantity: 1,
          metadata: { marketplace_line_id: "1" },
        }),
        await storePost(`/store/carts/${cartId}/line-items/${lineId}`, {
          quantity: 1,
          metadata: { marketplace_line_id: "1" },
        }),
      ]
      const cart = await getContainer()
        .resolve(Modules.CART)
        .retrieveCart(cartId, { select: ["metadata"] })

      expect(answers.map((answer) => [answer.status, answer.data.message])).toEqual(
        answers.map(() => [400, REFUSED])
      )
      expect(cart.metadata ?? {}).not.toHaveProperty("marketplace")
    })

    it("places a storefront order carrying the mark as an ordinary order", async () => {
      await marketplaceChannel()
      const cartId = await codCart()
      // A cart marked before the guard existed: the mark reaches the order all the same
      await getContainer()
        .resolve(Modules.CART)
        .updateCarts(cartId, { metadata: { marketplace: MARK } })
      const placed = await post<{ type?: string; order?: { id: string } }>(
        `/store/carts/${cartId}/complete`,
        {},
        storefront.headers
      )
      const orderId = placed.data.order?.id ?? ""
      const order = await getContainer()
        .resolve(Modules.ORDER)
        .retrieveOrder(orderId, { select: ["id", "metadata"] })
      const reviews = await eventually(
        () =>
          http.get<{ reviews: { order: { id: string } | null }[] }>("/admin/fraud/reviews", {
            headers: admin.headers,
          }),
        (answer) => answer.data.reviews.some((review) => review.order?.id === orderId)
      )
      const messages = await eventually(
        () =>
          http.get<{ messages: { template: string }[] }>(`/admin/orders/${orderId}/messages`, {
            headers: admin.headers,
          }),
        (answer) => answer.data.messages.some((one) => one.template === "order.placed")
      )
      const edit = await post("/admin/order-edits", { order_id: orderId }, admin.headers)

      expect(placed.data.type).toBe("order")
      // Medusa's completion copies the cart's metadata to the order
      expect(order.metadata).toMatchObject({ marketplace: MARK })
      expect(await isMarketplaceOrder(getContainer(), orderId)).toBe(false)
      // The import binds nothing to it
      expect(await placedOrderOf(getContainer(), "trendyol", "1")).toBeNull()
      // fraud-review and order-placed-message ran on it
      expect(reviews.data.reviews.map((review) => review.order?.id)).toContain(orderId)
      expect(messages.data.messages.map((one) => one.template)).toContain("order.placed")
      expect(edit.data.message).not.toBe("marketplaces.order_managed")
    })

    it("keeps a storefront's cart out of a marketplace's sales channel", async () => {
      const salesChannelId = await marketplaceChannel()
      const cartId = await codCart()
      const own = await storePost(`/store/carts/${cartId}`, {
        sales_channel_id: storefront.salesChannelId,
      })
      const moved = await storePost(`/store/carts/${cartId}`, { sales_channel_id: salesChannelId })
      // However it got there, such a cart does not complete
      await getContainer()
        .resolve(Modules.CART)
        .updateCarts(cartId, { sales_channel_id: salesChannelId })
      const { errors } = await completeCartWorkflow(getContainer()).run({
        input: { id: cartId },
        throwOnError: false,
      })

      expect(own.status).toBe(200)
      expect([moved.status, moved.data.message]).toEqual([400, "cart.sales_channel_refused"])
      expect((errors[0]?.error as { safeMessage?: string } | undefined)?.safeMessage).toBe(
        "cart.sales_channel_refused"
      )
    })

    it("still knows an imported order by its sales channel, and binds it", async () => {
      const salesChannelId = await marketplaceChannel()
      const orderId = await placeOrder(getContainer(), {
        regionId: shop.regionId,
        salesChannelId: shop.salesChannelId,
        shippingOptionId: shop.shippingOptionId,
        items: [{ variant_id: variantId, quantity: 1 }],
        address: PAYTR_ADDRESS,
        email: "alici@example.com",
      })
      // What the import writes: the order in the channel's sales channel, with its mark
      await getContainer()
        .resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
        .raw(`UPDATE "order" SET sales_channel_id = ?, metadata = ?::jsonb WHERE id = ?`, [
          salesChannelId,
          JSON.stringify({ marketplace: { ...MARK, remote_order_number: "2" } }),
          orderId,
        ])
      const edit = await post("/admin/order-edits", { order_id: orderId }, admin.headers)

      expect(await isMarketplaceOrder(getContainer(), orderId)).toBe(true)
      expect(await placedOrderOf(getContainer(), "trendyol", "2")).toBe(orderId)
      expect([edit.status, edit.data.message]).toEqual([409, "marketplaces.order_managed"])
    })
  },
})
