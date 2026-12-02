import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { startFakeN11 } from "@qticaret/testing"
import type { FakeN11 } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { MARKETPLACES_N11 } from "../../src/modules/platform-settings/features"
import { openAdapter } from "../../src/workflows/marketplace/adapters"
import { pollOrdersLocked } from "../../src/workflows/marketplace/orders-poll"
import { runStockPrice } from "../../src/workflows/marketplace/stock-run"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"
import { shelfOf, stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"

jest.setTimeout(240 * 1000)

/**
 * N11 over REST on the shared order and stock jobs: a package read from
 * the fake N11 opens one Medusa order with N11's money in kuruş and its
 * stock reserved, matched by the line's stock code (our barcode, the
 * listing's key); the stock and price then go to N11 as a price-stock
 * task in lira with two decimals, the order's units already off.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeN11
    let shop: StockShop
    let serial = 0

    managedForThisFile()

    const container = () => getContainer()
    const marketplace = () => container().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const poll = async () =>
      pollOrdersLocked(container(), "n11", await openAdapter(container(), "n11"), 5)
    const stock = async () =>
      runStockPrice(container(), "n11", await openAdapter(container(), "n11"), "on")

    /** A product with `units` on the shelf, listed on N11 under `key`. */
    const listed = async (units: number) => {
      serial++
      const key = `N11-${String(serial)}-${String(Date.now())}`
      const product = await stockedProduct(container(), shop, `n11-${key.toLowerCase()}`, units)
      await marketplace().createMarketplaceListings({
        channel: "n11",
        product_id: product.productId,
        variant_id: product.variantId,
        remote_key: key,
        barcode: key,
        status: "active",
      })
      fake.products.products.set(key, {
        stockCode: key,
        n11ProductId: 1,
        productMainId: product.productId,
        title: key,
        status: "Active",
        quantity: 0,
        salePrice: 0,
        listPrice: 0,
        categoryId: 1002,
        attributes: [],
        shipmentTemplate: "Standart Kargo",
      })
      return { ...product, key }
    }

    beforeAll(async () => {
      fake = await startFakeN11()
      process.env["N11_BASE_URL"] = fake.url
    })

    afterAll(async () => {
      Reflect.deleteProperty(process.env, "N11_BASE_URL")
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
              platform_flags: { [MARKETPLACES_N11]: true },
            })
          )
        )
      )
      expect(pushed.status).toBe(200)
      const saved = await settle(
        http.post(
          "/admin/integrations/credentials/n11",
          {
            settings: { shipment_template: "Standart Kargo", preparing_days: 2 },
            secrets: { app_key: fake.account.appKey, app_secret: fake.account.appSecret },
          },
          { headers: owner.headers }
        )
      )
      expect(saved.status).toBe(200)
    })

    it("imports an N11 package as one order, then sends stock and price in lira", async () => {
      const product = await listed(10)
      const now = Date.now()
      const number = String(880_000_000 + serial)
      fake.packages.push({
        id: 990_000 + serial,
        orderNumber: number,
        shipmentPackageStatus: "Created",
        currencyType: "TL",
        totalAmount: 199.9,
        orderDate: now - 2000,
        lastModifiedDate: now - 1000,
        lines: [
          {
            orderLineId: 770_000 + serial,
            stockCode: product.key,
            barcode: null,
            quantity: 1,
            price: 199.9,
            productName: "Deneme ürünü",
            commissionRate: 12,
          },
        ],
        shippingAddress: {
          fullName: "Deneme Alıcı",
          address: "Deneme Sk. 1",
          city: "İstanbul",
          district: "Kadıköy",
          gsm: "5550000000",
        },
      })
      await poll()
      await poll()

      const orders = await marketplace().listMarketplaceOrders({ remote_order_number: number })
      expect(orders).toHaveLength(1)
      expect(orders[0]?.state).toBe("open")
      const { data } = await container()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "order",
          fields: ["id", "total", "metadata", "email"],
          filters: { id: String(orders[0]?.order_id) },
        })
      const order = data[0] as { total: unknown; metadata: Record<string, unknown> | null }
      expect(Math.round(Number(order.total) * 100)).toBe(19_990)
      expect(order.metadata?.["marketplace"]).toMatchObject({ channel: "n11" })
      const [line] = await marketplace().listMarketplaceOrderLines({
        remote_line_id: String(770_000 + serial),
      })
      expect(line).toMatchObject({ quantity: 1, unit_price: 19_990 })
      expect(line?.commission_rate).toBe(12)
      expect(await shelfOf(container(), product.itemId, shop.locationId)).toMatchObject({
        stocked: 10,
        reserved: 1,
      })
      const issues = await marketplace().listMarketplaceIssues({ subject_id: number })
      expect(JSON.stringify(issues)).not.toMatch(/Deneme|Alıcı|555/)

      expect((await stock()).outcome).toBe("sent")
      const sent = fake.bodies
        .filter((each) => each.path === "/ms/product/tasks/price-stock-update")
        .flatMap(
          (each) => (each.body as { payload: { skus: Record<string, unknown>[] } }).payload.skus
        )
        .filter((sku) => sku["stockCode"] === product.key)
      expect(sent.at(-1)).toMatchObject({ stockCode: product.key, quantity: 9, currencyType: "TL" })
      expect(fake.products.products.get(product.key)).toMatchObject({ quantity: 9 })
    })
  },
})
