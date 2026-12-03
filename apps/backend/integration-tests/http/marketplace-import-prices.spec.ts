import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { linkSalesChannelsToStockLocationWorkflow } from "@medusajs/medusa/core-flows"
import { fakeMarketplaceCatalog, startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { openAdapter } from "../../src/workflows/marketplace/adapters"
import { ensureSalesChannel } from "../../src/workflows/marketplace/orders-channel"
import { runStockPrice } from "../../src/workflows/marketplace/stock-run"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"
import { stockShop } from "../helpers/stock"

jest.setTimeout(240 * 1000)

interface Answer {
  message?: string
  [key: string]: unknown
}

const ACTIVE = ["queued", "scanning", "importing"]

/**
 * Walk defects 1 and 2 against the fake Trendyol: a product imported with
 * its listing adopted is not "değişiklik var" for the import's own writes,
 * and the first stock-price send keeps the marketplace's struck-through
 * price (1499 ₺ beside 1299.50 ₺), never listPrice = salePrice.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let headers: Record<string, string>
    let trendyol: FakeTrendyol

    managedForThisFile()

    const marketplace = () => getContainer().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const get = (path: string) =>
      settle(http.get<Answer>(`/admin/marketplaces/trendyol${path}`, { headers }))
    const post = (path: string, body: unknown) =>
      settle(http.post<Answer>(`/admin/marketplaces/trendyol${path}`, body, { headers }))

    const settled = async (runId: string) => {
      for (let attempt = 0; attempt < 600; attempt++) {
        const run = (await get(`/imports/${runId}`)).data["run"] as { status: string }
        if (!ACTIVE.includes(run.status)) return run
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
      throw new Error("import run did not finish")
    }

    beforeAll(async () => {
      trendyol = await startFakeTrendyol()
      process.env["TRENDYOL_BASE_URL"] = trendyol.url
    })

    afterAll(async () => {
      Reflect.deleteProperty(process.env, "TRENDYOL_BASE_URL")
      await trendyol.close()
    })

    beforeEach(async () => {
      headers = (await createAdminUser(http, getContainer())).headers
      const plan = await settle(
        http.post(
          "/hooks/control-plane/plan",
          signed(
            doc(nextSerial(), {
              limits: { ...NO_LIMITS },
              platform_flags: { [MARKETPLACES_TRENDYOL]: true },
            })
          )
        )
      )
      expect(plan.status).toBe(200)
      const saved = await settle(
        http.post(
          "/admin/integrations/credentials/trendyol",
          {
            settings: { seller_id: trendyol.account.sellerId, test_mode: false },
            secrets: { api_key: trendyol.account.apiKey, api_secret: trendyol.account.apiSecret },
          },
          { headers }
        )
      )
      expect(saved.status).toBe(200)
    })

    it("keeps the marketplace's list price and adds no change of ours", async () => {
      const shop = await stockShop(getContainer())
      // The channel sells from the shop's warehouse: the imported stock goes live, nothing waits
      const sales = await ensureSalesChannel(getContainer(), "trendyol")
      await linkSalesChannelsToStockLocationWorkflow(getContainer()).run({
        input: { id: shop.locationId, add: [sales.sales_channel_id] },
      })
      const p = `LP${String(Date.now()).slice(-6)}`
      const [first] = fakeMarketplaceCatalog(p)
      const variant = first?.variants[0]
      if (!first || !variant) throw new Error("no catalog product")
      const barcode = `${p}BAR`
      trendyol.listings.seedCatalog(
        [
          {
            ...first,
            productMainId: `${p}-MAIN`,
            variants: [{ ...variant, barcode, quantity: 6, salePrice: 1299.5, listPrice: 1499 }],
          },
        ],
        new URL(trendyol.url).origin
      )

      const scanned = await post("/imports", {})
      expect(scanned.status).toBe(202)
      const runId = (scanned.data["run"] as { id: string }).id
      expect((await settled(runId)).status).toBe("ready")
      const started = await post(`/imports/${runId}/start`, {})
      expect(started.status).toBe(202)
      expect((await settled(runId)).status).toBe("done")

      const [listing] = await marketplace().listMarketplaceListings(
        { channel: "trendyol", remote_key: barcode },
        { select: ["id", "status", "content_dirty_at", "price_override"] }
      )
      expect(listing?.status).toBe("active")
      expect(listing?.price_override).toEqual({
        sale_price: 129_950,
        marketplace_prices: { sale: 129_950, list: 149_900 },
      })
      // The import's own pictures and description are no change of ours (defect 1)
      await new Promise((resolve) => setTimeout(resolve, 1500))
      const [after] = await marketplace().listMarketplaceListings(
        { id: listing?.id ?? "" },
        { select: ["content_dirty_at", "content_hash"] }
      )
      expect(after?.content_dirty_at).toBeNull()
      expect(after?.content_hash).toMatch(/^base:/)

      await runStockPrice(
        getContainer(),
        "trendyol",
        await openAdapter(getContainer(), "trendyol"),
        "on"
      )
      const line = trendyol.stock.sent
        .flat()
        .filter((each) => each.barcode === barcode)
        .at(-1)
      expect(line).toEqual({ barcode, quantity: 6, salePrice: 1299.5, listPrice: 1499 })
    })
  },
})
