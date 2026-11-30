import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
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

const DE_ADDRESS = {
  first_name: "Anna",
  last_name: "Schmidt",
  address_1: "Hauptstraße 1",
  city: "Berlin",
  province: "Berlin",
  postal_code: "10115",
  country_code: "de",
  phone: "+49 30 123456",
}

const sheet = (rate: string, day: string) =>
  fixedRateSource({
    source: "fake",
    rate_date: day,
    rates: { usd: { forex_buying: rate, forex_selling: rate } },
  })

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

interface ForeignPrices {
  currency_code: string
  variants: { id: string; rate_price: number | null; manual: number | null }[]
}

/**
 * docs/24 §3 D2-1: a variant's hand-set dollar price wins over the rate's
 * in a dollar cart, the daily run does not overwrite it, and clearing it
 * puts the rate's price back at once.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let shop: StockShop
    let storefront: Storefront

    managedForThisFile()

    const turnOn = async () => {
      await pushPlan(http, true, {}, { [INTERNATIONAL_SALES_READY]: true })
      forgetProcessCaches()
      if (!(await englishLegalReady(getContainer()))) {
        await approveEnglishContracts(http, owner.headers)
      }
      const saved = await settle(
        http.post(
          "/admin/platform-settings/international",
          { international_sales: true },
          { headers: owner.headers }
        )
      )
      expect(saved.status).toBe(200)
      return internationalRegionId(getContainer())
    }
    const unitPriceOf = async (regionId: string, variantId: string): Promise<number[]> => {
      const made = await settle(
        http.post<{ cart?: { id: string } }>(
          "/store/carts",
          {
            region_id: regionId,
            shipping_address: DE_ADDRESS,
            items: [{ variant_id: variantId, quantity: 1 }],
          },
          { headers: storefront.headers }
        )
      )
      expect(made.status).toBe(200)
      const { data } = await http.get<{ cart: { items: { unit_price: number }[] } }>(
        `/store/carts/${made.data.cart?.id ?? ""}?fields=items.unit_price`,
        { headers: storefront.headers }
      )
      return data.cart.items.map((item) => item.unit_price)
    }
    const path = (productId: string, variantId: string) =>
      `/admin/products/${productId}/foreign-prices/${variantId}`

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

    it("wins over the rate's price, survives a run and goes back to the rate's when cleared", async () => {
      const container = getContainer()
      const regionId = await turnOn()
      const { productId, variantId } = await stockedProduct(container, shop, "elle-fiyat", 10, 1000)
      useExchangeRateSource(sheet("40", "2026-11-26"))
      await runExchangeRates(container, new Date(Date.now() - 2 * 60 * 60 * 1000))
      // 1000 / 40 = 25, up to x.99
      expect(await unitPriceOf(regionId, variantId)).toEqual([25.99])

      // Only the international currency, whole positive cents
      const wrong = await settle(
        http.post(path(productId, variantId), { currency_code: "eur", amount: 1999 }, owner)
      )
      expect(wrong.status).toBe(400)
      expect(JSON.stringify(wrong.data)).toMatch(/foreign_price\.currency_mismatch|USD/)
      const zero = await settle(
        http.post(path(productId, variantId), { currency_code: "usd", amount: 0 }, owner)
      )
      expect(zero.status).toBe(400)

      const set = await settle(
        http.post<ForeignPrices>(
          path(productId, variantId),
          { currency_code: "usd", amount: 1999 },
          owner
        )
      )
      expect(set.status).toBe(200)
      expect(set.data.variants).toEqual([
        expect.objectContaining({ id: variantId, rate_price: 25.99, manual: 19.99 }),
      ])
      expect(await unitPriceOf(regionId, variantId)).toEqual([19.99])

      // The next run writes the hand-set price, not 1000 / 44
      useExchangeRateSource(sheet("44", "2026-11-27"))
      expect(
        await runExchangeRates(container, new Date(Date.now() - 60 * 60 * 1000))
      ).toMatchObject({ ok: true })
      expect(await unitPriceOf(regionId, variantId)).toEqual([19.99])

      const read = await http.get<ForeignPrices>(
        `/admin/products/${productId}/foreign-prices`,
        owner
      )
      expect(read.data.currency_code).toBe("usd")
      expect(read.data.variants[0]).toMatchObject({ rate_price: 22.99, manual: 19.99 })

      // Cleared: the newest run's price at once
      const cleared = await settle(
        http.delete<ForeignPrices>(`${path(productId, variantId)}?currency_code=usd`, owner)
      )
      expect(cleared.status).toBe(200)
      expect(cleared.data.variants[0]?.manual).toBeNull()
      expect(await unitPriceOf(regionId, variantId)).toEqual([22.99])
    })

    it("refuses another product's variant", async () => {
      const container = getContainer()
      await turnOn()
      const first = await stockedProduct(container, shop, "elle-bir", 10, 1000)
      const second = await stockedProduct(container, shop, "elle-iki", 10, 1000)
      const refused = await settle(
        http.post(
          path(first.productId, second.variantId),
          { currency_code: "usd", amount: 1999 },
          owner
        )
      )
      expect(refused.status).toBe(404)
    })
  },
})
