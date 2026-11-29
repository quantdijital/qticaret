import { createPriceListsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { runExchangeRates } from "../../src/jobs/exchange-rates"
import { forgetProcessCaches } from "../../src/lib/cache/process-caches"
import { fixedRateSource, useExchangeRateSource } from "../../src/lib/exchange-rates/source"
import { INTERNATIONAL_SALES_READY } from "../../src/modules/platform-settings/features"
import { PRICE_HISTORY_MODULE } from "../../src/modules/price-history"
import type PriceHistoryModuleService from "../../src/modules/price-history/service"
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

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const sheet = (rate: string, day: string) =>
  fixedRateSource({
    source: "fake",
    rate_date: day,
    rates: { usd: { forex_buying: rate, forex_selling: rate } },
  })

interface Shown {
  current: string
  regular: string
  before: string | null
  on_sale: boolean
  basis: string | null
}

/**
 * docs/24 §3 D2-2: the international currency's prices, rewritten by the
 * daily rate run, have their own history; the `/en` page's price before a
 * discount is the lowest of the dollar prices before it, never lira's.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let shop: StockShop
    let storefront: Storefront

    managedForThisFile()

    const history = () => getContainer().resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)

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
    }

    // The variant's dollar prices in the order recorded, once `want` is among them (events land after the write)
    async function dollarChanges(variantId: string, want: number): Promise<number[]> {
      let changes: number[] = []
      for (let attempt = 0; attempt < 100; attempt++) {
        const rows = await history().listPriceRecords(
          { variant_id: variantId, currency_code: "usd" },
          { order: { seq: "ASC" } }
        )
        // Two writers (the event, the hourly check) may record one change twice
        changes = rows
          .map((row) => row.amount)
          .filter((amount, index, all) => index === 0 || amount !== all[index - 1])
        if (changes.includes(want)) {
          return changes
        }
        await pause(100)
      }
      throw new Error(`no ${String(want)} in ${JSON.stringify(changes)}`)
    }

    const shown = async (variantId: string, currency: string) => {
      const read = await settle(
        http.get<{ price_display: Record<string, Shown> }>(
          `/store/price-display?variant_id=${variantId}&currency_code=${currency}`,
          { headers: storefront.headers }
        )
      )
      expect(read.status).toBe(200)
      return read.data.price_display[variantId]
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

    it("records the rate run's dollar prices and strikes the lowest dollar price on /en", async () => {
      const container = getContainer()
      await turnOn()
      const { variantId } = await stockedProduct(container, shop, "kur-gecmis", 10, 1000)
      const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000)

      // 1000 / 40 = 25, rounded up to 25.99; the next day 1000 / 44 = 22.73, 22.99
      useExchangeRateSource(sheet("40", "2026-11-26"))
      expect(await runExchangeRates(container, hoursAgo(2))).toMatchObject({ ok: true })
      expect(await dollarChanges(variantId, 25.99)).toEqual([25.99])
      useExchangeRateSource(sheet("44", "2026-11-27"))
      expect(await runExchangeRates(container, hoursAgo(1))).toMatchObject({ ok: true })
      expect(await dollarChanges(variantId, 22.99)).toEqual([25.99, 22.99])
      // Lira's history is its own: the opening price, untouched by the rate
      const lira = await history().listPriceRecords({ variant_id: variantId, currency_code: "try" })
      expect(lira.every((row) => row.amount === 1000)).toBe(true)

      // A dollar sale below both: the struck price is the lowest dollar price before it
      await createPriceListsWorkflow(container).run({
        input: {
          price_lists_data: [
            {
              title: "Dollar sale",
              description: "D2-2",
              status: "active",
              prices: [{ variant_id: variantId, amount: 19.99, currency_code: "usd" }],
            },
          ],
        },
      })
      expect(await shown(variantId, "usd")).toMatchObject({
        current: "19.99",
        before: "22.99",
        on_sale: true,
        basis: "history",
      })
      // A currency no shopper is priced in reads nothing (review of #565); case is normalised
      for (const code of ["gbp", "GBP"]) {
        const refused = await settle(
          http.get(`/store/price-display?variant_id=${variantId}&currency_code=${code}`, {
            headers: storefront.headers,
          })
        )
        expect(refused.status).toBe(400)
      }
      // The Turkish page knows nothing of it
      expect(await shown(variantId, "try")).toMatchObject({
        current: "1000.00",
        before: null,
        on_sale: false,
      })
    })
  },
})
