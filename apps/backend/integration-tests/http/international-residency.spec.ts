import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { runExchangeRates } from "../../src/jobs/exchange-rates"
import { forgetProcessCaches } from "../../src/lib/cache/process-caches"
import { RESIDENCY_KEY } from "../../src/lib/international/residency"
import { fixedRateSource, useExchangeRateSource } from "../../src/lib/exchange-rates/source"
import { PAYTR_PAYMENT_PROVIDER_ID } from "../../src/lib/payments/checkout"
import {
  CATALOG_BOOKING,
  INTERNATIONAL_SALES_READY,
  NON_PHYSICAL_PRODUCTS,
} from "../../src/modules/platform-settings/features"
import { englishLegalReady } from "../../src/workflows/legal/translations"
import { createAdminUser } from "../helpers/admin"
import { pushPlan } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { approveEnglishContracts } from "../helpers/legal"
import { storeReturnUrls } from "../helpers/paytr"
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

const AT_HOME = { turkish_citizen: true, resident_in_turkey: true }
const ABROAD = { turkish_citizen: true, resident_in_turkey: false }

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

interface ResidencyAnswer {
  residency?: { asked: boolean; declaration: unknown; lira_required: boolean }
  message?: string
}

/**
 * docs/24 D1-6: with "Uyruk/ikamet beyanı iste" on, a foreign-currency cart
 * holding a service product asks the buyer's citizenship and residence
 * before paying; a resident Turkish citizen pays in lira. The declaration
 * has its own route and never comes through the cart's metadata.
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
    const residency = (cartId: string, body?: unknown) =>
      settle(
        body === undefined
          ? http.get<ResidencyAnswer>(`/store/carts/${cartId}/residency`, {
              headers: storefront.headers,
            })
          : http.post<ResidencyAnswer>(`/store/carts/${cartId}/residency`, body, {
              headers: storefront.headers,
            })
      )
    const startPayment = (cartId: string) =>
      settle(
        http.post<{ message?: string }>(
          `/store/carts/${cartId}/payment-session`,
          { provider_id: PAYTR_PAYMENT_PROVIDER_ID, return_urls: storeReturnUrls() },
          { headers: storefront.headers }
        )
      )
    // The order contracts accepted in English as the /en checkout shows them (adr/0041 §2):
    // the residency rules run before the consent check, so this only lets a payment past
    const acceptContracts = async (cartId: string) => {
      const documents: { kind: string; version: number; locale?: string; body_hash?: string }[] = []
      for (const kind of ["distance_sales", "pre_information"]) {
        const shown = await settle(
          http.get<{ document?: { version: number; locale?: string; body_hash?: string } }>(
            `/store/carts/${cartId}/legal/${kind}?locale=en`,
            { headers: storefront.headers }
          )
        )
        expect(shown.status).toBe(200)
        const { version, locale, body_hash } = shown.data.document ?? { version: 0 }
        documents.push({
          kind,
          version,
          ...(locale === undefined ? {} : { locale }),
          ...(body_hash === undefined ? {} : { body_hash }),
        })
      }
      const accepted = await settle(
        http.post(
          `/store/carts/${cartId}/legal-consents`,
          { documents },
          { headers: storefront.headers }
        )
      )
      expect(accepted.status).toBe(200)
    }

    // A dollar cart of one service product, the shop asking the declaration
    const serviceCart = async (handle: string, asks = true) => {
      const container = getContainer()
      await pushPlan(http, true, {}, { [INTERNATIONAL_SALES_READY]: true })
      forgetProcessCaches()
      // The sales gate asks the order contracts approved in English (PR #550)
      if (!(await englishLegalReady(container))) {
        await approveEnglishContracts(http, owner.headers)
      }
      expect(
        (await staff("/admin/platform-settings/international", { international_sales: true }))
          .status
      ).toBe(200)
      // A dated product is a service: both flags on, as the shop turns them on
      for (const key of [NON_PHYSICAL_PRODUCTS, CATALOG_BOOKING]) {
        expect((await staff(`/admin/features/${key}`, { enabled: true })).status).toBe(200)
      }
      expect(
        (await staff("/admin/platform-settings/booking", { residency_declaration: asks })).status
      ).toBe(200)
      const { productId, variantId } = await stockedProduct(container, shop, handle, 10, 1000)
      expect(
        (await staff(`/admin/products/${productId}/catalog`, { kind: "service" })).status
      ).toBe(200)
      useExchangeRateSource(
        fixedRateSource({
          source: "fake",
          rate_date: "2026-11-26",
          rates: { usd: { forex_buying: "40", forex_selling: "40" } },
        })
      )
      await runExchangeRates(container, new Date(Date.now() - 60 * 60 * 1000))
      const made = await settle(
        http.post<{ cart?: { id: string; currency_code: string } }>(
          "/store/carts",
          {
            region_id: await internationalRegionId(container),
            shipping_address: DE_ADDRESS,
            items: [{ variant_id: variantId, quantity: 1 }],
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

    it("asks the declaration, sends a resident citizen to lira and lets one living abroad pay", async () => {
      const cartId = await serviceCart("hizmet-beyan")
      const asked = await residency(cartId)
      expect(asked.data.residency).toEqual({ asked: true, declaration: null, lira_required: false })

      const missing = await startPayment(cartId)
      expect(missing.status).toBe(400)
      expect(JSON.stringify(missing.data)).toMatch(/international\.residency_required/)

      const home = await residency(cartId, AT_HOME)
      expect(home.status).toBe(200)
      expect(home.data.residency).toMatchObject({ declaration: AT_HOME, lira_required: true })
      const lira = await startPayment(cartId)
      expect(lira.status).toBe(400)
      expect(JSON.stringify(lira.data)).toMatch(/international\.resident_in_lira/)

      expect((await residency(cartId, ABROAD)).data.residency?.lira_required).toBe(false)
      await acceptContracts(cartId)
      const paid = await startPayment(cartId)
      expect(JSON.stringify(paid.data)).not.toMatch(/international\.resid|legal\./)

      // Kept server-side on the cart, with when it was given
      const [cart] = await getContainer()
        .resolve(Modules.CART)
        .listCarts({ id: cartId }, { select: ["id", "metadata"] })
      expect(cart?.metadata?.[RESIDENCY_KEY]).toMatchObject({
        ...ABROAD,
        declared_at: expect.any(String) as unknown,
      })
    })

    it("refuses the declaration through the cart's metadata and any field beyond the two", async () => {
      const cartId = await serviceCart("hizmet-metadata")
      const smuggled = await settle(
        http.post(
          `/store/carts/${cartId}`,
          { metadata: { [RESIDENCY_KEY]: ABROAD } },
          { headers: storefront.headers }
        )
      )
      expect(smuggled.status).toBe(400)
      expect(JSON.stringify(smuggled.data)).toMatch(/cart\.metadata_reserved/)
      expect((await residency(cartId, { ...ABROAD, declared_at: "2020-01-01" })).status).toBe(400)
      expect((await residency(cartId, { turkish_citizen: "no" })).status).toBe(400)
    })

    it("asks nothing with the setting off", async () => {
      const cartId = await serviceCart("hizmet-kapali", false)
      expect((await residency(cartId)).data.residency?.asked).toBe(false)
      const refused = await residency(cartId, ABROAD)
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/international\.residency_not_asked/)
      await acceptContracts(cartId)
      const paid = await startPayment(cartId)
      expect(JSON.stringify(paid.data)).not.toMatch(/international\.resid|legal\./)
    })
  },
})
