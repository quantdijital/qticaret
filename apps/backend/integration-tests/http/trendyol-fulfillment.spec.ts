import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { isConflictError } from "../../src/lib/errors"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { openAdapter } from "../../src/workflows/marketplace/adapters"
import { pushChannelPackages } from "../../src/workflows/marketplace/fulfillment-run"
import { pollOrdersLocked } from "../../src/workflows/marketplace/orders-poll"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"

jest.setTimeout(240 * 1000)

interface PackagesAnswer {
  marketplace: {
    channel: string
    packages: {
      last_pushed_status: string | null
      waiting: string | null
      push_error: string | null
      fulfillment_mode: string
      invoice_number: string | null
      own_tracking_number: string | null
      label_ready: boolean
    }[]
  } | null
}

/**
 * T-P7a: a Trendyol order's package told from the shop's acts. Started on
 * the order screen → Picking; its invoice number → Invoiced; handed over
 * with the shop's own carrier → the tracking number; by Trendyol's carrier
 * the label is kept on the parcel. A part shipment is refused; a refusal
 * from Trendyol is an issue with its sentence, and nothing is marked sent.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeTrendyol
    let shop: StockShop
    let headers: Record<string, string>
    let serial = 0

    managedForThisFile()

    const container = () => getContainer()
    const marketplace = () => container().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const poll = async () =>
      pollOrdersLocked(container(), "trendyol", await openAdapter(container(), "trendyol"), 5)

    /** The job's run; a subscriber's run holding the key is waited out. */
    const push = async () => {
      for (let tries = 0; tries < 20; tries += 1) {
        try {
          await pushChannelPackages(
            container(),
            "trendyol",
            await openAdapter(container(), "trendyol")
          )
          return
        } catch (error) {
          if (!isConflictError(error)) {
            throw error
          }
          await new Promise((resolve) => setTimeout(resolve, 250))
        }
      }
    }

    /** A Trendyol order of one listed product, imported; its Medusa order's id. */
    const imported = async (tracking?: number) => {
      serial++
      const barcode = `TP7-${String(serial)}-${String(Date.now())}`
      const product = await stockedProduct(container(), shop, `tp7-${barcode.toLowerCase()}`, 5)
      await marketplace().createMarketplaceListings({
        channel: "trendyol",
        product_id: product.productId,
        variant_id: product.variantId,
        remote_key: barcode,
        barcode,
        status: "active",
      })
      const pkg = fake.orders.add([{ barcode, quantity: 2, amount: 150 }])
      if (tracking !== undefined) {
        fake.orders.assignTracking(pkg.id, tracking)
      }
      await poll()
      const [row] = await marketplace().listMarketplaceOrders({
        remote_order_number: pkg.orderNumber,
      })
      expect(row?.order_id).toBeTruthy()
      return { orderId: String(row?.order_id), pkg }
    }

    const packagesOf = async (orderId: string) =>
      (await http.get<PackagesAnswer>(`/admin/orders/${orderId}/marketplace-packages`, { headers }))
        .data.marketplace

    const writesOf = (packageId: number) =>
      fake.packageWrites.filter((write) => write.packageId === packageId)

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

    it("tells Picking, Invoiced and the own carrier's tracking number, once each", async () => {
      const mode = await settle(
        http.post(
          "/admin/marketplaces/trendyol/listing-settings",
          { fulfillment_mode: "own_carrier" },
          { headers }
        )
      )
      expect(mode.status).toBe(200)
      const { orderId, pkg } = await imported()

      const started = await settle(
        http.post(`/admin/orders/${orderId}/marketplace-packages/picking`, {}, { headers })
      )
      expect(started.status).toBe(202)
      await push()
      expect(writesOf(pkg.id).map((write) => write.status)).toEqual(["Picking"])

      const invoiced = await settle(
        http.post(
          `/admin/orders/${orderId}/marketplace-packages/invoice`,
          { invoice_number: "QTA2026000000001" },
          { headers }
        )
      )
      expect(invoiced.status).toBe(202)
      await push()
      expect(writesOf(pkg.id).at(-1)).toMatchObject({
        status: "Invoiced",
        invoiceNumber: "QTA2026000000001",
      })

      const shipped = await settle(
        http.post(
          `/admin/orders/${orderId}/ship`,
          { notify: false, tracking: { carrier: "Yurtiçi", number: "YK12345678", url: null } },
          { headers }
        )
      )
      expect(shipped.status).toBe(200)
      for (let tries = 0; tries < 20 && writesOf(pkg.id).length < 3; tries += 1) {
        await push()
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      expect(writesOf(pkg.id).map((write) => write.kind)).toEqual(["status", "status", "tracking"])
      expect(writesOf(pkg.id).at(-1)?.trackingNumber).toBe("YK12345678")

      await push()
      expect(writesOf(pkg.id)).toHaveLength(3)
      const read = await packagesOf(orderId)
      expect(read?.packages[0]).toMatchObject({
        last_pushed_status: "tracking",
        waiting: null,
        push_error: null,
        fulfillment_mode: "own_carrier",
        invoice_number: "QTA2026000000001",
        own_tracking_number: "YK12345678",
      })
    })

    it("keeps the agreed carrier's label on the parcel for the bulk print", async () => {
      const { orderId, pkg } = await imported(7_330_000_000_777)
      const shipped = await settle(
        http.post(`/admin/orders/${orderId}/ship`, { notify: false }, { headers })
      )
      expect(shipped.status).toBe(200)
      const fulfillmentId = (shipped.data as { fulfillment_id: string }).fulfillment_id
      for (let tries = 0; tries < 20; tries += 1) {
        await push()
        if ((await packagesOf(orderId))?.packages[0]?.label_ready) {
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      expect(writesOf(pkg.id).map((write) => write.kind)).toEqual(["status", "label"])
      const fulfillment = await container()
        .resolve(Modules.FULFILLMENT)
        .retrieveFulfillment(fulfillmentId)
      expect(typeof fulfillment.data?.["label_file_id"]).toBe("string")
      expect(fulfillment.data?.["label_base64"] ?? null).toBeNull()
    })

    it("refuses a part shipment, ours and Medusa's", async () => {
      const { orderId } = await imported()
      const order = await http.get<{ order: { items: { id: string }[] } }>(
        `/admin/orders/${orderId}?fields=items.id`,
        { headers }
      )
      const item = order.data.order.items[0]?.id ?? ""
      const ours = await settle(
        http.post(
          `/admin/orders/${orderId}/ship`,
          { notify: false, items: [{ id: item, quantity: 1 }] },
          { headers }
        )
      )
      expect(ours.status).toBe(409)
      expect(JSON.stringify(ours.data)).toContain("marketplaces.ship_whole_package")
      const medusa = await settle(
        http.post(
          `/admin/orders/${orderId}/fulfillments`,
          { items: [{ id: item, quantity: 1 }] },
          { headers }
        )
      )
      expect(medusa.status).toBe(409)
    })

    it("files Trendyol's refusal as an issue and marks nothing sent", async () => {
      const { orderId, pkg } = await imported()
      await settle(
        http.post(`/admin/orders/${orderId}/marketplace-packages/picking`, {}, { headers })
      )
      fake.queue({
        status: 400,
        body: { errors: [{ key: "package.status.invalid", message: "Paket bu duruma geçemez" }] },
      })
      await push()
      expect(writesOf(pkg.id)).toEqual([])
      const read = await packagesOf(orderId)
      expect(read?.packages[0]).toMatchObject({ last_pushed_status: null, waiting: "picking" })
      expect(read?.packages[0]?.push_error).toBeTruthy()
      const issues = await marketplace().listMarketplaceIssues({
        trigger_type: "fulfillment_push_failed",
      })
      expect(issues.map((issue) => issue.text)).toContain("Paket bu duruma geçemez")
    })

    it("gives the order a 0 shipping method on a system option the shop does not list", async () => {
      const { orderId } = await imported()
      const { data } = await container()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "order",
          fields: ["shipping_methods.amount", "shipping_methods.shipping_option_id"],
          filters: { id: orderId },
        })
      const methods = (
        data[0] as {
          shipping_methods: { amount: unknown; shipping_option_id: string | null }[]
        }
      ).shipping_methods
      expect(methods).toHaveLength(1)
      expect(Number(methods[0]?.amount)).toBe(0)
      const optionId = methods[0]?.shipping_option_id ?? ""
      expect(optionId).toBeTruthy()
      // A second order takes the same option, not a new one
      const second = await imported()
      const { data: again } = await container()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "order",
          fields: ["shipping_methods.shipping_option_id"],
          filters: { id: second.orderId },
        })
      expect(
        (again[0] as { shipping_methods: { shipping_option_id: string }[] }).shipping_methods[0]
          ?.shipping_option_id
      ).toBe(optionId)
      const listed = await http.get<{ options: { id: string }[] }>(
        "/admin/shipping-setup/options",
        { headers }
      )
      expect(listed.data.options.map((option) => option.id)).not.toContain(optionId)
    })

    it("answers null for an order that is not the marketplace's, and 404 for its writes", async () => {
      const other = await settle(
        http.get<PackagesAnswer>("/admin/orders/order_missing/marketplace-packages", { headers })
      )
      expect(other.status).toBe(200)
      expect(other.data.marketplace).toBeNull()
      const start = await settle(
        http.post("/admin/orders/order_missing/marketplace-packages/picking", {}, { headers })
      )
      expect(start.status).toBe(404)
    })
  },
})
