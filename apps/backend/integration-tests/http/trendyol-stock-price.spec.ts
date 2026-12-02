import type { IProductModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol, FakeTrendyolStockLine } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { openAdapter } from "../../src/workflows/marketplace/adapters"
import { runStockPrice } from "../../src/workflows/marketplace/stock-run"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"

jest.setTimeout(240 * 1000)

/**
 * T-P4: a channel's stock and price. The orders are read before the stock
 * goes (what Trendyol sold is reserved here first); an unchanged line is
 * not sent again; the channel's rule and buffer, and a listing's own
 * price, change the line; a paused-and-zeroed channel sends 0 once and,
 * back to active, everything again; the sent prices are kept by day.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeTrendyol
    let shop: StockShop
    let headers: Record<string, string>

    managedForThisFile()

    const container = () => getContainer()
    const marketplace = () => container().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const run = async () =>
      runStockPrice(container(), "trendyol", await openAdapter(container(), "trendyol"), "on")
    const lineOf = (barcode: string): FakeTrendyolStockLine | undefined =>
      fake.stock.sent
        .flat()
        .filter((line) => line.barcode === barcode)
        .at(-1)
    const sendsOf = (barcode: string) =>
      fake.stock.sent.flat().filter((line) => line.barcode === barcode).length

    const listed = async (quantity: number) => {
      const barcode = `TP4-${String(Date.now())}-${String(Math.floor(Math.random() * 1000))}`
      const product = await stockedProduct(
        container(),
        shop,
        `tp4-${barcode.toLowerCase()}`,
        quantity
      )
      await marketplace().createMarketplaceListings({
        channel: "trendyol",
        product_id: product.productId,
        variant_id: product.variantId,
        remote_key: barcode,
        barcode,
        status: "active",
      })
      fake.listings.products.set(barcode, {
        id: 1,
        barcode,
        productMainId: product.productId,
        title: barcode,
        approved: true,
        rejected: false,
        archived: false,
        onSale: true,
        quantity: 0,
        salePrice: 0,
        reasons: [],
      })
      return { barcode, ...product }
    }

    const channelRow = async () => {
      const [row] = await marketplace().listMarketplaceChannels({ channel: "trendyol" })
      return row as { id: string; stock_halt: string | null }
    }

    beforeAll(async () => {
      fake = await startFakeTrendyol()
      process.env["TRENDYOL_BASE_URL"] = fake.url
    })

    afterAll(async () => {
      Reflect.deleteProperty(process.env, "TRENDYOL_BASE_URL")
      await fake.close()
    })

    beforeEach(async () => {
      const owner = await createAdminUser(http, getContainer())
      headers = owner.headers
      shop = await stockShop(container())
      const pushed = await settle(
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
      expect(pushed.status).toBe(200)
      const saved = await settle(
        http.post(
          "/admin/integrations/credentials/trendyol",
          {
            settings: { seller_id: fake.account.sellerId, test_mode: false },
            secrets: { api_key: fake.account.apiKey, api_secret: fake.account.apiSecret },
          },
          { headers }
        )
      )
      expect(saved.status).toBe(200)
    })

    it("reads the orders first, then sends; an unchanged line is not sent again", async () => {
      const { barcode } = await listed(10)
      fake.orders.add([{ barcode, amount: 100 }])
      expect((await run()).outcome).toBe("sent")
      // The order Trendyol took is reserved here before the stock went
      expect(lineOf(barcode)).toEqual({ barcode, quantity: 9, salePrice: 100, listPrice: 100 })
      const sends = sendsOf(barcode)
      await run()
      expect(sendsOf(barcode)).toBe(sends)

      const [listing] = await marketplace().listMarketplaceListings({ remote_key: barcode })
      const history = await marketplace().listMarketplacePriceHistories({
        listing_id: listing?.id,
      })
      expect(history.map((row) => [row.min_price, row.last_price])).toEqual([[10_000, 10_000]])
    })

    it("applies the channel's rule and buffer, and a listing's own price", async () => {
      const { barcode, variantId } = await listed(10)
      const rule = await settle(
        http.post(
          "/admin/marketplaces/trendyol/listing-settings",
          { price_percent: 15, price_rounding: "x90", stock_buffer: 2 },
          { headers }
        )
      )
      expect(rule.status).toBe(200)
      expect((rule.data as { settings: unknown }).settings).toMatchObject({
        vat_rate: 20,
        price_percent: 15,
      })
      // A panel that only knows the VAT rate and carrier keeps the rule
      await settle(
        http.post(
          "/admin/marketplaces/trendyol/listing-settings",
          { vat_rate: 10, cargo_company_id: null },
          { headers }
        )
      )
      await run()
      expect(lineOf(barcode)).toMatchObject({ quantity: 8, salePrice: 115.9, listPrice: 115.9 })

      const own = await settle(
        http.post(
          `/admin/marketplaces/trendyol/listings/${variantId}/price-override`,
          { price_override: { sale_price: 9_000 } },
          { headers }
        )
      )
      expect(own.status).toBe(200)
      await run()
      expect(lineOf(barcode)).toMatchObject({ salePrice: 90 })
      const unknown = await settle(
        http.post(
          "/admin/marketplaces/trendyol/listings/variant_none/price-override",
          { price_override: null },
          { headers }
        )
      )
      expect(unknown.status).toBe(404)
    })

    it("zeroes once when paused and zeroed, and sends everything back on resume", async () => {
      const { barcode } = await listed(5)
      await run()
      expect(lineOf(barcode)?.quantity).toBe(5)
      const channel = await channelRow()
      await marketplace().updateMarketplaceChannels({ id: channel.id, state: "paused_zero" })
      expect((await run()).outcome).toBe("zeroed")
      expect(lineOf(barcode)?.quantity).toBe(0)
      const sends = sendsOf(barcode)
      await run()
      expect(sendsOf(barcode)).toBe(sends)
      expect((await channelRow()).stock_halt).toBe("zeroed")

      await marketplace().updateMarketplaceChannels({ id: channel.id, state: "active" })
      // The same body as the first send is refused within 15 minutes: read as already sent
      fake.stock.now = () => Date.now() + 16 * 60 * 1000
      expect((await run()).outcome).toBe("sent")
      expect(lineOf(barcode)?.quantity).toBe(5)
      expect((await channelRow()).stock_halt).toBeNull()
    })

    it("keeps the sent price in kuruş: a paused listing's 0 goes once, at the same price (C1)", async () => {
      const { barcode } = await listed(4)
      await run()
      const [listing] = await marketplace().listMarketplaceListings({ remote_key: barcode })
      expect(Number(listing?.last_sent_price)).toBe(10_000)
      await marketplace().updateMarketplaceListings({ id: listing?.id ?? "", status: "paused" })
      fake.stock.now = () => Date.now() + 16 * 60 * 1000
      await run()
      expect(lineOf(barcode)).toEqual({ barcode, quantity: 0, salePrice: 100, listPrice: 100 })
      const sends = sendsOf(barcode)
      await run()
      await run()
      expect(sendsOf(barcode)).toBe(sends)
      const [after] = await marketplace().listMarketplaceListings({ remote_key: barcode })
      expect(Number(after?.last_sent_price)).toBe(10_000)
      const history = await marketplace().listMarketplacePriceHistories({
        listing_id: listing?.id,
      })
      expect(history.map((row) => [row.min_price, row.last_price])).toEqual([[10_000, 10_000]])
    })

    it("sends 0 to a sent listing a problem now stops, zeroing mode too (O2)", async () => {
      const { barcode, variantId } = await listed(6)
      await run()
      expect(lineOf(barcode)?.quantity).toBe(6)
      await container()
        .resolve<IProductModuleService>(Modules.PRODUCT)
        .updateProductVariants(variantId, { manage_inventory: false })
      fake.stock.now = () => Date.now() + 16 * 60 * 1000
      await run()
      expect(lineOf(barcode)).toMatchObject({ quantity: 0, salePrice: 100 })
      const issues = await marketplace().listMarketplaceIssues({
        subject_id: variantId,
        code: "inventory_untracked",
        resolved_at: null,
      })
      expect(issues).toHaveLength(1)

      const second = await listed(7)
      await run()
      await container()
        .resolve<IProductModuleService>(Modules.PRODUCT)
        .updateProductVariants(second.variantId, { manage_inventory: false })
      const channel = await channelRow()
      await marketplace().updateMarketplaceChannels({ id: channel.id, state: "paused_zero" })
      fake.stock.now = () => Date.now() + 32 * 60 * 1000
      expect((await run()).outcome).toBe("zeroed")
      expect(lineOf(second.barcode)).toMatchObject({ quantity: 0, salePrice: 100 })
    })

    it("puts the price back when the batch refuses it; it never enters the history (verification)", async () => {
      const { barcode } = await listed(5)
      await run()
      const [listing] = await marketplace().listMarketplaceListings({ remote_key: barcode })
      const id = listing?.id ?? ""
      await marketplace().updateMarketplaceListings({ id, price_override: { sale_price: 12_000 } })
      fake.stock.refuse.set(barcode, ["Fiyat aralık dışında."])
      await run()
      expect(lineOf(barcode)).toMatchObject({ salePrice: 120 })
      // The next run reads the batch: refused, so what stood before is back
      await run()
      const [after] = await marketplace().listMarketplaceListings({ id })
      expect(Number(after?.last_sent_price)).toBe(10_000)
      expect(after?.last_sent_stock).toBe(5)
      const history = await marketplace().listMarketplacePriceHistories({ listing_id: id })
      expect(history.map((row) => [row.min_price, row.last_price])).toEqual([[10_000, 10_000]])
      fake.stock.refuse.delete(barcode)
    })

    it("sends nothing while paused", async () => {
      const { barcode } = await listed(3)
      const channel = await channelRow()
      await marketplace().updateMarketplaceChannels({ id: channel.id, state: "paused" })
      expect((await run()).outcome).toBe("paused")
      expect(sendsOf(barcode)).toBe(0)
    })
  },
})
