import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { runExchangeRates } from "../../src/jobs/exchange-rates"
import { forgetProcessCaches } from "../../src/lib/cache/process-caches"
import { fixedRateSource, useExchangeRateSource } from "../../src/lib/exchange-rates/source"
import { INTERNATIONAL_SALES_READY } from "../../src/modules/platform-settings/features"
import { englishLegalReady } from "../../src/workflows/legal/translations"
import { createAdminUser } from "../helpers/admin"
import { pushPlan } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { approveEnglishContracts } from "../helpers/legal"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(240 * 1000)

async function internationalRegionId(container: MedusaContainer): Promise<string> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "region",
    fields: ["id", "metadata"],
  })
  const region = (data as { id: string; metadata?: Record<string, unknown> | null }[]).find(
    (row) => row.metadata?.["market"] === "international"
  )
  if (!region) {
    throw new Error("no international region")
  }
  return region.id
}

interface LimitAnswer {
  export_limit?: { over_value: boolean; over_weight: boolean; exceeded: boolean }
  message?: string
}

/**
 * docs/24 D2-5: with "ETGB sınırı uyarısı" on, a foreign-currency cart past
 * micro-export's limits (30.000 €, 600 kg) is flagged by its own read;
 * worked out on the server from the cart's lines and the stored rates.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let shop: StockShop
    let storefront: Storefront

    managedForThisFile()

    const staff = (url: string, body: unknown) =>
      settle(http.post<{ message?: string }>(url, body, { headers: owner.headers }))
    const limitOf = (cartId: string) =>
      settle(
        http.get<LimitAnswer>(`/store/carts/${cartId}/export-limit`, {
          headers: storefront.headers,
        })
      )

    // International sales on, a product priced in lira, then the TCMB's dollar and euro
    // stored (40 and 45 lira): the rate run writes the product's dollar price
    const openAbroad = async (handle: string, price: number, warns: boolean) => {
      const container = getContainer()
      await pushPlan(http, true, {}, { [INTERNATIONAL_SALES_READY]: true })
      forgetProcessCaches()
      if (!(await englishLegalReady(container))) {
        await approveEnglishContracts(http, owner.headers)
      }
      expect(
        (await staff("/admin/platform-settings/international", { international_sales: true }))
          .status
      ).toBe(200)
      expect(
        (
          await staff("/admin/platform-settings/international", {
            etgb_limit_warning: warns,
          })
        ).status
      ).toBe(200)
      const { variantId } = await stockedProduct(container, shop, handle, 10, price)
      useExchangeRateSource(
        fixedRateSource({
          source: "fake",
          rate_date: "2026-11-26",
          rates: {
            usd: { forex_buying: "40", forex_selling: "40" },
            eur: { forex_buying: "45", forex_selling: "45" },
          },
        })
      )
      await runExchangeRates(container, new Date(Date.now() - 60 * 60 * 1000))
      forgetProcessCaches()
      return variantId
    }

    const dollarCart = async (variantId: string, quantity = 1) => {
      const made = await settle(
        http.post<{ cart?: { id: string; currency_code: string } }>(
          "/store/carts",
          {
            region_id: await internationalRegionId(getContainer()),
            items: [{ variant_id: variantId, quantity }],
          },
          { headers: storefront.headers }
        )
      )
      expect(made.status).toBe(200)
      expect(made.data.cart?.currency_code).toBe("usd")
      return made.data.cart?.id ?? ""
    }

    beforeEach(async () => {
      forgetProcessCaches()
      const container = getContainer()
      await loadTrAddressFixture(container)
      shop = await stockShop(container)
      storefront = await createStorefront(container)
      owner = await createAdminUser(http, container)
    })

    afterEach(() => {
      useExchangeRateSource(null)
    })

    it("flags a dollar cart worth over 30.000 € only while the setting is on", async () => {
      // 1.500.000 TL ÷ 40 = 37.500 $; × 40 ÷ 45 = 33.333 €
      const variantId = await openAbroad("etgb-deger", 1_500_000, false)
      const cartId = await dollarCart(variantId)

      const off = await limitOf(cartId)
      expect(off.status).toBe(200)
      expect(off.data.export_limit).toEqual({
        over_value: false,
        over_weight: false,
        exceeded: false,
      })

      expect(
        (await staff("/admin/platform-settings/international", { etgb_limit_warning: true })).status
      ).toBe(200)
      forgetProcessCaches()
      const on = await limitOf(cartId)
      expect(on.status).toBe(200)
      expect(on.data.export_limit).toEqual({ over_value: true, over_weight: false, exceeded: true })
    })

    it("flags a cart over 600 kg by its variants' weights, and passes a small one", async () => {
      const variantId = await openAbroad("etgb-agirlik", 1000, true)
      const container = getContainer()
      // The product weighs 500 g; a small cart stays within both limits
      const small = await dollarCart(variantId)
      expect((await limitOf(small)).data.export_limit?.exceeded).toBe(false)

      // 2 × 350 kg (grams, the shop's unit) = 700 kg
      await container.resolve(Modules.PRODUCT).updateProductVariants(variantId, { weight: 350_000 })
      const heavy = await dollarCart(variantId, 2)
      expect((await limitOf(heavy)).data.export_limit).toEqual({
        over_value: false,
        over_weight: true,
        exceeded: true,
      })
    })

    it("reads a lira cart as within the limits and an unknown cart as missing", async () => {
      const variantId = await openAbroad("etgb-tl", 1_500_000, true)
      const lira = await settle(
        http.post<{ cart?: { id: string } }>(
          "/store/carts",
          { region_id: shop.regionId, items: [{ variant_id: variantId, quantity: 1 }] },
          { headers: storefront.headers }
        )
      )
      expect(lira.status).toBe(200)
      const liraId = lira.data.cart?.id ?? ""
      expect((await limitOf(liraId)).data.export_limit?.exceeded).toBe(false)

      expect((await limitOf("cart_unknown")).status).toBe(404)
    })
  },
})
