import { createCartWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { marketplaceShippingOptionId } from "../../src/workflows/marketplace/orders-shipping"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { PAYTR_ADDRESS } from "../helpers/paytr"
import { stockShop, stockedProduct } from "../helpers/stock"
import { createStorefront } from "../helpers/storefront"
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(120 * 1000)

/**
 * PR #646 review O2: the marketplace orders' system option ("Pazaryeri
 * kargosu", 0 TL, `enabled_in_store` false) is never a shopper's. Medusa's
 * cart checks the option against the store context (`enabled_in_store`
 * "true", `listShippingOptionsForCartWithPricingWorkflow`): it is not
 * listed and cannot be set on a cart; the cart's total stays as it was.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient

    it("is neither listed nor taken at the storefront", async () => {
      const container = getContainer()
      await loadTrAddressFixture(container)
      const shop = await stockShop(container)
      const storefront = await createStorefront(container)
      const product = await stockedProduct(container, shop, "mp-option-guard", 5)
      const optionId = await marketplaceShippingOptionId(container)
      const { result } = await createCartWorkflow(container).run({
        input: {
          region_id: shop.regionId,
          sales_channel_id: storefront.salesChannelId,
          currency_code: "try",
          items: [{ variant_id: product.variantId, quantity: 1 }],
          shipping_address: PAYTR_ADDRESS,
          billing_address: PAYTR_ADDRESS,
        },
      })
      const cartId = result.id

      const listed = await settle(
        http.get<{ shipping_options: { id: string }[] }>(
          `/store/shipping-options?cart_id=${cartId}`,
          { headers: storefront.headers }
        )
      )
      expect(listed.status).toBe(200)
      expect(listed.data.shipping_options.map((option) => option.id)).not.toContain(optionId)
      // The shop's own option is there: the list itself works
      expect(listed.data.shipping_options.length).toBeGreaterThan(0)

      const before = await http.get<{ cart: { total: number; shipping_total: number } }>(
        `/store/carts/${cartId}`,
        { headers: storefront.headers }
      )
      const chosen = await settle(
        http.post(
          `/store/carts/${cartId}/shipping-methods`,
          { option_id: optionId },
          { headers: storefront.headers }
        )
      )
      expect(chosen.status).toBeGreaterThanOrEqual(400)
      expect(chosen.status).toBeLessThan(500)
      const after = await http.get<{
        cart: { total: number; shipping_total: number; shipping_methods: unknown[] }
      }>(`/store/carts/${cartId}`, { headers: storefront.headers })
      expect(after.data.cart.total).toBe(before.data.cart.total)
      expect(after.data.cart.shipping_methods).toHaveLength(0)
    })
  },
})
