import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { runExchangeRates } from "../../src/jobs/exchange-rates"
import { forgetProcessCaches } from "../../src/lib/cache/process-caches"
import { fixedRateSource, useExchangeRateSource } from "../../src/lib/exchange-rates/source"
import type { ExchangeRateSource } from "../../src/lib/exchange-rates/source"
import {
  BANK_TRANSFER_PAYMENT_PROVIDER_ID,
  PAYTR_PAYMENT_PROVIDER_ID,
} from "../../src/lib/payments/checkout"
import { EXCHANGE_RATES_MODULE } from "../../src/modules/exchange-rates"
import type ExchangeRatesModuleService from "../../src/modules/exchange-rates/service"
import { storeReturnUrls } from "../helpers/paytr"
import { INTERNATIONAL_SALES_READY } from "../../src/modules/platform-settings/features"
import { orderRateOf } from "../../src/workflows/international/cart-lock"
import { englishLegalReady } from "../../src/workflows/legal/translations"
import { createAdminUser } from "../helpers/admin"
import { pushPlan } from "../helpers/ai"
import { managedForThisFile } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import {
  approveEnglishContract,
  approveEnglishContracts,
  publishTurkishContract,
} from "../helpers/legal"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(240 * 1000)

const TR_ADDRESS = {
  first_name: "Ayşe",
  last_name: "Yılmaz",
  address_1: "Moda Caddesi No: 1 Daire: 2",
  address_2: "Caferağa",
  city: "Kadıköy",
  province: "İstanbul",
  postal_code: "34710",
  country_code: "tr",
  phone: "0532 123 45 67",
}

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

interface RegionRow {
  id: string
  currency_code: string
  metadata?: Record<string, unknown> | null
  countries?: { iso_2: string }[]
  payment_providers?: { id: string }[]
}

async function regions(container: MedusaContainer): Promise<RegionRow[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "region",
    fields: ["id", "currency_code", "metadata", "countries.iso_2", "payment_providers.id"],
  })
  return data as RegionRow[]
}

const international = async (container: MedusaContainer) =>
  (await regions(container)).find((region) => region.metadata?.["market"] === "international")

/**
 * docs/24 §3 D1-1, D1-2: "Yurt dışı satış" refused until the platform's
 * acknowledgement; with it, saving the section makes the international
 * region (Turkey never in it); the TCMB job prices it; a cart keeps the
 * rate it started with.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let shop: StockShop
    let storefront: Storefront

    managedForThisFile()

    const save = (body: Record<string, unknown>) =>
      settle(
        http.post<{ message?: string }>("/admin/platform-settings/international", body, {
          headers: owner.headers,
        })
      )
    const ready = async () => {
      await pushPlan(http, true, {}, { [INTERNATIONAL_SALES_READY]: true })
      forgetProcessCaches()
    }
    const turnOn = async () => {
      await ready()
      // The English order contracts once per test (a test may turn sales on twice)
      if (!(await englishLegalReady(getContainer()))) {
        await approveEnglishContracts(http, owner.headers)
      }
      const saved = await save({ international_sales: true })
      expect(saved.status).toBe(200)
      const region = await international(getContainer())
      if (!region) {
        throw new Error("no international region")
      }
      return region
    }
    const useSource = (source: ExchangeRateSource) => {
      useExchangeRateSource(source)
    }
    const cart = async (body: Record<string, unknown>) =>
      settle(
        http.post<{ cart?: { id: string; currency_code: string; region_id: string } }>(
          "/store/carts",
          body,
          { headers: storefront.headers }
        )
      )
    const unitPrices = async (cartId: string): Promise<number[]> => {
      const { data } = await http.get<{ cart: { items: { unit_price: number }[] } }>(
        `/store/carts/${cartId}?fields=items.unit_price`,
        { headers: storefront.headers }
      )
      return data.cart.items.map((item) => item.unit_price)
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

    it("refuses turning sales on until the platform acknowledges the legal preconditions", async () => {
      const refused = await save({ international_sales: true })
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/international\.legal_not_ready/)
      // The rest of the section saves; no region is made while off
      expect((await save({ currency: "eur" })).status).toBe(200)
      expect(await international(getContainer())).toBeUndefined()
      // Turkey is never one of its countries
      const turkey = await save({ countries: ["de", "tr"] })
      expect(turkey.status).toBe(400)
    })

    it("refuses turning sales on until the English order contracts are approved (D1 Ön koşul)", async () => {
      await ready()
      const missing = await save({ international_sales: true })
      expect(missing.status).toBe(400)
      expect(JSON.stringify(missing.data)).toMatch(/international\.english_legal_missing/)
      expect(await international(getContainer())).toBeUndefined()
      // Approved in English: the same save goes on and makes the region
      await approveEnglishContracts(http, owner.headers)
      expect((await save({ international_sales: true })).status).toBe(200)
      expect(await international(getContainer())).toBeDefined()
    })

    it("makes the international region on save, without Turkey, and updates it in place", async () => {
      const region = await turnOn()
      expect(region.currency_code).toBe("usd")
      const codes = (region.countries ?? []).map((country) => country.iso_2)
      expect(codes).toContain("de")
      expect(codes).not.toContain("tr")
      expect((region.payment_providers ?? []).map((provider) => provider.id)).toEqual([
        PAYTR_PAYMENT_PROVIDER_ID,
      ])
      // Turkey stays in the TRY region
      const lira = (await regions(getContainer())).find((each) => each.id === shop.regionId)
      expect(lira?.currency_code).toBe("try")
      expect((lira?.countries ?? []).map((country) => country.iso_2)).toEqual(["tr"])

      // Saved again: the same region, in EUR, with the shop's countries only
      expect((await save({ currency: "eur", countries: ["de", "fr"] })).status).toBe(200)
      const again = await international(getContainer())
      expect(again?.id).toBe(region.id)
      expect(again?.currency_code).toBe("eur")
      expect((again?.countries ?? []).map((country) => country.iso_2).sort()).toEqual(["de", "fr"])

      // Off: the region stays, with no country
      expect((await save({ international_sales: false })).status).toBe(200)
      expect((await international(getContainer()))?.countries ?? []).toEqual([])
    })

    it("keeps a Turkish address in lira", async () => {
      const region = await turnOn()
      // A foreign cart opens only on a rate young enough (security review of PR #542)
      useSource(sheet("40", "2026-11-26"))
      await runExchangeRates(getContainer(), new Date(Date.now() - 60 * 60 * 1000))
      // A Turkish address in the international region is refused
      const abroad = await cart({ region_id: region.id, shipping_address: TR_ADDRESS })
      expect(abroad.status).toBe(400)
      expect(JSON.stringify(abroad.data)).toMatch(/international\.turkey_address_in_lira/)
      // Nor can a foreign cart's address be changed to a Turkish one
      const foreign = await cart({ region_id: region.id, shipping_address: DE_ADDRESS })
      expect(foreign.data.cart?.currency_code).toBe("usd")
      const moved = await settle(
        http.post(
          `/store/carts/${foreign.data.cart?.id ?? ""}`,
          { shipping_address: TR_ADDRESS },
          { headers: storefront.headers }
        )
      )
      expect(moved.status).toBe(400)
      // With a Turkish address the cart is in lira
      const home = await cart({ region_id: shop.regionId, shipping_address: TR_ADDRESS })
      expect(home.status).toBe(200)
      expect(home.data.cart?.currency_code).toBe("try")
    })

    it("prices the region from the TCMB rate, keeps a cart's rate, and keeps prices when a fetch fails", async () => {
      const container = getContainer()
      const region = await turnOn()
      const { variantId } = await stockedProduct(container, shop, "kur-bicak", 10, 1000)

      // Two runs an hour apart, just before now: the lock window is measured from the real clock
      const day = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 60 * 60 * 1000)
      useSource(sheet("40", "2026-11-26"))
      expect(await runExchangeRates(container, day(2))).toMatchObject({
        ran: true,
        ok: true,
      })
      // 1000 / 40 = 25, rounded up to x.99
      const first = await cart({
        region_id: region.id,
        shipping_address: DE_ADDRESS,
        items: [{ variant_id: variantId, quantity: 1 }],
      })
      expect(first.status).toBe(200)
      const firstId = first.data.cart?.id ?? ""
      expect(first.data.cart?.currency_code).toBe("usd")
      expect(await unitPrices(firstId)).toEqual([25.99])

      // The next day's rate: new carts take it, the first keeps its own
      useSource(sheet("44", "2026-11-27"))
      expect(await runExchangeRates(container, day(1))).toMatchObject({
        ok: true,
      })
      const second = await cart({
        region_id: region.id,
        shipping_address: DE_ADDRESS,
        items: [{ variant_id: variantId, quantity: 1 }],
      })
      expect(await unitPrices(second.data.cart?.id ?? "")).toEqual([22.99])
      await http.post(
        `/store/carts/${firstId}/line-items`,
        { variant_id: variantId, quantity: 1 },
        { headers: storefront.headers }
      )
      expect(await unitPrices(firstId)).toEqual([25.99])
      expect(await orderRateOf(container, firstId, "usd")).toMatchObject({
        rate: "40",
        rate_date: "2026-11-26",
        source: "fake",
        rate_type: "forex_selling",
        rounding: "ninety_nine",
      })

      // A failed fetch and a rate that jumped keep the last prices, never zero ones
      useSource({ id: "fake", latest: () => Promise.reject(new Error("ECONNRESET")) })
      expect(await runExchangeRates(container)).toMatchObject({ ran: true, ok: false })
      useSource(sheet("80", "2026-11-28"))
      expect(await runExchangeRates(container)).toMatchObject({ ran: true, ok: false })
      const { data: prices } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "product_variant",
        fields: ["price_set.prices.amount", "price_set.prices.currency_code"],
        filters: { id: variantId },
      })
      const amounts = (
        prices[0] as { price_set: { prices: { amount: number; currency_code: string }[] } }
      ).price_set.prices
        .filter((price) => price.currency_code === "usd")
        .map((price) => price.amount)
      expect(amounts.length).toBeGreaterThan(0)
      expect(Math.min(...amounts)).toBeGreaterThan(0)
      expect(amounts).toContain(22.99)
      const alerts = await container
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ trigger_type: "exchange_rates.refresh_failed" })
      expect(alerts.length).toBe(2)
    })

    const startPayment = (cartId: string, providerId: string) =>
      settle(
        http.post<{ message?: string }>(
          `/store/carts/${cartId}/payment-session`,
          providerId === PAYTR_PAYMENT_PROVIDER_ID
            ? { provider_id: providerId, return_urls: storeReturnUrls() }
            : { provider_id: providerId },
          { headers: storefront.headers }
        )
      )
    // A priced international cart: a run an hour ago at 40 lira, one line of 1000 lira
    const pricedCart = async (handle: string) => {
      const container = getContainer()
      const region = await turnOn()
      const { variantId } = await stockedProduct(container, shop, handle, 10, 1000)
      useSource(sheet("40", "2026-11-26"))
      await runExchangeRates(container, new Date(Date.now() - 60 * 60 * 1000))
      const made = await cart({
        region_id: region.id,
        shipping_address: DE_ADDRESS,
        items: [{ variant_id: variantId, quantity: 1 }],
      })
      expect(made.status).toBe(200)
      return { region, variantId, cartId: made.data.cart?.id ?? "" }
    }
    const addCode = (cartId: string, code: string) =>
      settle(
        http.post(
          `/store/carts/${cartId}/promotions`,
          { promo_codes: [code] },
          { headers: storefront.headers }
        )
      )

    it("stops international carts when the acknowledgement is withdrawn (review H1)", async () => {
      const region = await turnOn()
      await pushPlan(http, true, {}, { [INTERNATIONAL_SALES_READY]: false })
      forgetProcessCaches()
      // The region empties at once, without the shop saving anything
      expect((await international(getContainer()))?.countries ?? []).toEqual([])
      // Nor does naming the region make a cart in it
      const refused = await cart({ region_id: region.id })
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/international\.sales_closed/)
      // A save of the section's other fields does not give the countries back
      expect((await save({ margin_percent: 2 })).status).toBe(200)
      expect((await international(getContainer()))?.countries ?? []).toEqual([])
    })

    it("refuses a provider the region does not take, and an old rate (review H2, M2)", async () => {
      const { cartId } = await pricedCart("kur-saglayici")
      const bank = await startPayment(cartId, BANK_TRANSFER_PAYMENT_PROVIDER_ID)
      expect(bank.status).toBe(400)
      expect(JSON.stringify(bank.data)).toMatch(/payments\.provider_not_in_region/)

      // Three weekday runs without a rate: the market stops selling on the old one
      const rates = getContainer().resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
      const run = await rates.lastRun("usd")
      await rates.updateExchangePriceRuns({
        id: run?.id ?? "",
        applied_at: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
      })
      const stale = await startPayment(cartId, PAYTR_PAYMENT_PROVIDER_ID)
      expect(stale.status).toBe(400)
      expect(JSON.stringify(stale.data)).toMatch(/international\.sales_closed/)
      // Nor does an old rate open a new foreign cart (security review of PR #542, I2)
      const region = await international(getContainer())
      const refused = await cart({ region_id: region?.id ?? "", shipping_address: DE_ADDRESS })
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/international\.sales_closed/)
    })

    it("refuses a foreign-currency cart shipped abroad and billed to Turkey (PR #558 review)", async () => {
      const { cartId } = await pricedCart("fatura-ulkesi")
      // The Store API refuses the Turkish invoice address on the dollar cart
      const billed = await settle(
        http.post(
          `/store/carts/${cartId}`,
          { billing_address: TR_ADDRESS },
          { headers: storefront.headers }
        )
      )
      expect(billed.status).toBe(400)
      expect(JSON.stringify(billed.data)).toMatch(/international\.turkey_address_in_lira/)
      // However it got there (a saved address id skips the hook), checkout refuses it
      await getContainer()
        .resolve(Modules.CART)
        .updateCarts(cartId, { billing_address: { ...TR_ADDRESS, country_code: "TR" } })
      const paid = await startPayment(cartId, PAYTR_PAYMENT_PROVIDER_ID)
      expect(paid.status).toBe(400)
      expect(JSON.stringify(paid.data)).toMatch(/international\.turkey_address_in_lira/)
    })

    it("stops paying in another currency while a new Turkish contract has no English text (PR #550, M1)", async () => {
      const { cartId } = await pricedCart("yeni-surum")
      // A new Turkish version with sales on: no English text is in force for it
      await publishTurkishContract(http, owner.headers, "pre_information", " Yeni sürüm.")
      const missing = await startPayment(cartId, PAYTR_PAYMENT_PROVIDER_ID)
      expect(missing.status).toBe(400)
      expect(JSON.stringify(missing.data)).toMatch(/international\.english_orders_paused/)
      // Nor does the /en checkout show the Turkish text in its place
      const contract = await settle(
        http.get(`/store/carts/${cartId}/legal/pre_information?locale=en`, {
          headers: storefront.headers,
        })
      )
      expect(contract.status).toBe(400)
      expect(JSON.stringify(contract.data)).toMatch(/international\.english_orders_paused/)
      // With sales on, the section's other settings still save (L1)
      expect((await save({ international_sales: true, margin_percent: 2 })).status).toBe(200)

      // Approved in English for it: the international rules let the payment on
      await approveEnglishContract(http, owner.headers, "pre_information")
      const again = await startPayment(cartId, PAYTR_PAYMENT_PROVIDER_ID)
      expect(JSON.stringify(again.data)).not.toMatch(/international\./)
      const english = await settle(
        http.get<{ document?: { locale?: string } }>(
          `/store/carts/${cartId}/legal/pre_information?locale=en`,
          { headers: storefront.headers }
        )
      )
      expect(english.status).toBe(200)
      expect(english.data.document?.locale).toBe("en")
    })

    it("ignores a lira fixed promotion on a dollar cart and refuses one with no currency (review M3)", async () => {
      const container = getContainer()
      const fixed = (code: string, currency: string | null) => ({
        code,
        type: "standard" as const,
        status: "active" as const,
        application_method: {
          type: "fixed" as const,
          target_type: "order" as const,
          allocation: "across" as const,
          value: 5,
          ...(currency ? { currency_code: currency } : {}),
        },
      })
      await container
        .resolve(Modules.PROMOTION)
        .createPromotions([fixed("TL5", "try"), fixed("BARE5", null)])

      // Medusa leaves a promotion in another currency off the cart's total
      const { cartId: first } = await pricedCart("kur-kampanya")
      await addCode(first, "TL5")
      const { data } = await http.get<{ cart: { discount_total: number } }>(
        `/store/carts/${first}?fields=discount_total`,
        { headers: storefront.headers }
      )
      expect(data.cart.discount_total).toBe(0)

      // One with no currency discounts any cart 1:1: its payment is refused
      const { cartId: secondId } = await pricedCart("kur-kampanya-2")
      await addCode(secondId, "BARE5")
      const refused = await startPayment(secondId, PAYTR_PAYMENT_PROVIDER_ID)
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/international\.promotion_currency/)
    })

    it("refuses a promotion whose basket minimum is in lira on a dollar cart (D1-3)", async () => {
      await getContainer()
        .resolve(Modules.PROMOTION)
        .createPromotions([
          {
            code: "MIN10",
            type: "standard",
            status: "active",
            application_method: {
              type: "percentage",
              target_type: "order",
              allocation: "across",
              value: 10,
            },
            // The panel's basket minimum: lira, which Medusa would read as dollars
            rules: [{ attribute: "item_total", operator: "gte", values: ["1"] }],
          },
        ])
      const { cartId } = await pricedCart("kur-alt-sinir")
      await addCode(cartId, "MIN10")
      const refused = await startPayment(cartId, PAYTR_PAYMENT_PROVIDER_ID)
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/international\.promotion_minimum/)
    })

    it("raises a locked cart's price when the lira price rose since its run (review M1)", async () => {
      const container = getContainer()
      const { variantId, cartId } = await pricedCart("kur-zam")
      expect(await unitPrices(cartId)).toEqual([25.99])
      // The shop raises the lira price after the run
      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "product_variant",
        fields: ["price_set.id"],
        filters: { id: variantId },
      })
      const priceSetId = (data[0] as { price_set: { id: string } }).price_set.id
      const pricing = container.resolve(Modules.PRICING)
      const [lira] = await pricing.listPrices({ price_set_id: [priceSetId], currency_code: "try" })
      await pricing.addPrices([
        {
          priceSetId,
          prices: [
            {
              id: lira?.id,
              currency_code: "try",
              amount: 2000,
              min_quantity: null,
              max_quantity: null,
              rules: {},
            },
          ],
        },
      ] as Parameters<typeof pricing.addPrices>[0])
      const changed = await startPayment(cartId, PAYTR_PAYMENT_PROVIDER_ID)
      expect(changed.status).toBe(409)
      expect(JSON.stringify(changed.data)).toMatch(/cart\.prices_changed/)
      // 2000 / 40 = 50, up to x.99: the higher of the locked and today's conversion
      expect(await unitPrices(cartId)).toEqual([50.99])
    })

    it("never runs while sales are off", async () => {
      useSource(sheet("40", "2026-11-26"))
      expect(await runExchangeRates(getContainer())).toEqual({ ran: false })
    })
  },
})
