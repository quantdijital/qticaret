import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { openAdapter } from "../../src/workflows/marketplace/adapters"
import { pollOrdersLocked } from "../../src/workflows/marketplace/orders-poll"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"
import { holdsOf, shelfOf, stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"

jest.setTimeout(240 * 1000)

interface OrderRead {
  id: string
  email: string | null
  customer_id: string | null
  sales_channel_id: string | null
  status: string
  total: unknown
  metadata: Record<string, unknown> | null
  items: { id: string; quantity: number; adjustments: { code: string; amount: number }[] }[]
  payment_collections: { status: string }[]
}

/**
 * T-P5: Trendyol's packages read from the fake into Medusa orders. One
 * remote order is one order whatever its packages do (a poll read twice,
 * a split); the marketplace's money stays to the kuruş with both discounts
 * as line adjustments; no e-mail, no customer; a short shelf still opens
 * the order, marked short with an `oversold` bell; a cancel lets the units
 * go; an awaiting package only holds stock; an unknown barcode waits.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeTrendyol
    let shop: StockShop
    let serial = 0

    managedForThisFile()

    const container = () => getContainer()
    const marketplace = () => container().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const poll = async () =>
      pollOrdersLocked(container(), "trendyol", await openAdapter(container(), "trendyol"), 5)

    const orderOf = async (id: string): Promise<OrderRead> => {
      const { data } = await container()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "order",
          fields: [
            "id",
            "email",
            "customer_id",
            "sales_channel_id",
            "status",
            "total",
            "metadata",
            "items.id",
            "items.quantity",
            "items.detail.quantity",
            "items.adjustments.code",
            "items.adjustments.amount",
            "payment_collections.status",
          ],
          filters: { id },
        })
      return data[0] as OrderRead
    }

    const rowOf = async (number: string) => {
      const [row] = await marketplace().listMarketplaceOrders({ remote_order_number: number })
      return row
    }

    /** A product with `stock` on the shelf, listed on Trendyol under `barcode`. */
    const listed = async (stock: number | null, listing = true) => {
      serial++
      const barcode = `TP5-${String(serial)}-${String(Date.now())}`
      const product = await stockedProduct(container(), shop, `tp5-${barcode.toLowerCase()}`, stock)
      if (listing) {
        await marketplace().createMarketplaceListings({
          channel: "trendyol",
          product_id: product.productId,
          variant_id: product.variantId,
          remote_key: barcode,
          barcode,
          status: "active",
        })
      }
      return { ...product, barcode }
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
          { headers: owner.headers }
        )
      )
      expect(saved.status).toBe(200)
    })

    it("opens one order with the marketplace's money, no buyer account, short of stock", async () => {
      const product = await listed(1)
      const pkg = fake.orders.add([
        { barcode: product.barcode, quantity: 2, amount: 150, discount: 10, tyDiscount: 5.25 },
      ])
      await poll()
      await poll()

      const orders = await marketplace().listMarketplaceOrders({
        remote_order_number: pkg.orderNumber,
      })
      expect(orders).toHaveLength(1)
      const row = orders[0]
      expect(row?.state).toBe("open")
      const order = await orderOf(String(row?.order_id))
      expect(Math.round(Number(order.total) * 100)).toBe(Math.round(pkg.totalPrice * 100))
      expect(order.email ?? null).toBeNull()
      expect(order.customer_id ?? null).toBeNull()
      expect(order.metadata?.["marketplace"]).toMatchObject({ channel: "trendyol" })
      expect(order.metadata?.["stock_short"]).toBeTruthy()
      expect(order.payment_collections[0]?.status).toBe("completed")
      const codes = order.items[0]?.adjustments.map((adjustment) => adjustment.code).sort()
      expect(codes).toEqual(["MP_MARKETPLACE_DISCOUNT", "MP_SELLER_DISCOUNT"])

      const [channel] = await marketplace().listMarketplaceChannels({ channel: "trendyol" })
      expect(order.sales_channel_id).toBe(channel?.sales_channel_id)
      expect(order.sales_channel_id).not.toBe(shop.salesChannelId)

      const shelf = await shelfOf(container(), product.itemId, shop.locationId)
      expect(shelf).toMatchObject({ stocked: 1, reserved: 2 })
      const [line] = await marketplace().listMarketplaceOrderLines({
        remote_line_id: String(pkg.lines[0]?.id),
      })
      expect(line).toMatchObject({ quantity: 2, unit_price: 15_000, seller_discount: 2_000 })
      expect(line?.commission_rate).toBe(15)

      const issues = await marketplace().listMarketplaceIssues({ subject_id: pkg.orderNumber })
      expect(issues.map((issue) => issue.code)).toContain("oversold")
      expect(JSON.stringify(issues)).not.toMatch(/Deneme|Alıcı|0555/)
      const bells = await container()
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ trigger_type: "marketplaces.oversold" })
      expect(bells.length).toBeGreaterThan(0)
    })

    it("keeps a split package in the same order and lets a cancelled one's units go", async () => {
      const first = await listed(10)
      const second = await listed(10)
      const pkg = fake.orders.add([
        { barcode: first.barcode, amount: 100 },
        { barcode: second.barcode, amount: 50 },
      ])
      await poll()
      // Read before the split: it leaves the old package only its remaining lines
      const movedLineId = String(pkg.lines[1]?.id)
      const moved = fake.orders.split(pkg.id, [Number(movedLineId)])
      await poll()

      expect(
        await marketplace().listMarketplaceOrders({ remote_order_number: pkg.orderNumber })
      ).toHaveLength(1)
      const [line] = await marketplace().listMarketplaceOrderLines({
        remote_line_id: movedLineId,
      })
      const [newPackage] = await marketplace().listMarketplacePackages({
        remote_package_id: String(moved.id),
      })
      expect(line?.marketplace_package_id).toBe(newPackage?.id)
      const [oldPackage] = await marketplace().listMarketplacePackages({
        remote_package_id: String(pkg.id),
      })
      expect(oldPackage?.superseded_by).toBe(newPackage?.id)

      fake.orders.cancel(moved.id)
      await poll()
      expect(await holdsOf(container(), second.itemId)).toBe(0)
      expect(await holdsOf(container(), first.itemId)).toBe(1)

      fake.orders.cancel(pkg.id)
      await poll()
      const row = await rowOf(pkg.orderNumber)
      expect(row?.state).toBe("cancelled")
      expect((await orderOf(String(row?.order_id))).status).toBe("canceled")
      expect(await holdsOf(container(), first.itemId)).toBe(0)
    })

    it("holds an awaiting package's stock without an order, then opens it once created", async () => {
      const product = await listed(5)
      const pkg = fake.orders.add([{ barcode: product.barcode, quantity: 2, amount: 80 }], {
        status: "Awaiting",
      })
      await poll()
      let row = await rowOf(pkg.orderNumber)
      expect(row).toMatchObject({ state: "awaiting", order_id: null })
      expect((await shelfOf(container(), product.itemId, shop.locationId)).reserved).toBe(2)

      fake.orders.setStatus(pkg.id, "Created")
      await poll()
      row = await rowOf(pkg.orderNumber)
      expect(row?.state).toBe("open")
      expect((await shelfOf(container(), product.itemId, shop.locationId)).reserved).toBe(2)
      expect(await holdsOf(container(), product.itemId)).toBe(1)
    })

    it("waits on an unknown barcode and opens the order once a listing carries it", async () => {
      const product = await listed(3, false)
      const pkg = fake.orders.add([{ barcode: product.barcode, amount: 40 }])
      await poll()
      expect(await rowOf(pkg.orderNumber)).toMatchObject({ state: "unmatched", order_id: null })
      const issues = await marketplace().listMarketplaceIssues({ subject_id: pkg.orderNumber })
      expect(issues.map((issue) => issue.code)).toContain("unmatched_sku")

      await marketplace().createMarketplaceListings({
        channel: "trendyol",
        product_id: product.productId,
        variant_id: product.variantId,
        remote_key: product.barcode,
        status: "active",
      })
      await poll()
      const row = await rowOf(pkg.orderNumber)
      expect(row?.state).toBe("open")
      expect(row?.order_id).toBeTruthy()
    })
  },
})
