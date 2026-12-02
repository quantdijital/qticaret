import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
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
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(240 * 1000)

const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n", "latin1")

interface BuyerOrder {
  order_id: string
  remote_order_number: string
  name_hint: string | null
  erased: boolean
}

/**
 * T-P7b: a Trendyol order's invoice, by the shop elsewhere (its number,
 * then its PDF sent as a file) or by our e-invoice (no number by hand);
 * a line cancelled on Trendyol taken off the Medusa order (O6); a
 * marketplace buyer found by phone, or name and order number, and erased
 * once nothing is left to ship (D6).
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeTrendyol
    let shop: StockShop
    let owner: Awaited<ReturnType<typeof createAdminUser>>
    let serial = 0

    managedForThisFile()

    const container = () => getContainer()
    const marketplace = () => container().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const adapter = () => openAdapter(container(), "trendyol")
    const poll = async () => pollOrdersLocked(container(), "trendyol", await adapter(), 5)
    const post = <T = Record<string, unknown>>(url: string, body: unknown) =>
      settle(http.post<T>(url, body, { headers: owner.headers }))

    /** The job's run; a subscriber's run holding the key is waited out. */
    const push = async () => {
      for (let tries = 0; tries < 20; tries += 1) {
        try {
          await pushChannelPackages(container(), "trendyol", await adapter())
          return
        } catch (error) {
          if (!isConflictError(error)) {
            throw error
          }
          await new Promise((resolve) => setTimeout(resolve, 250))
        }
      }
    }

    /** A Trendyol order of `lines` listed products, imported; its ids. */
    const imported = async (lines = 1) => {
      const inputs = []
      for (let index = 0; index < lines; index += 1) {
        serial++
        const barcode = `TP7B-${String(serial)}-${String(Date.now())}`
        const product = await stockedProduct(container(), shop, `tp7b-${barcode.toLowerCase()}`, 5)
        await marketplace().createMarketplaceListings({
          channel: "trendyol",
          product_id: product.productId,
          variant_id: product.variantId,
          remote_key: barcode,
          barcode,
          status: "active",
        })
        inputs.push({ barcode, quantity: 1, amount: 150 })
      }
      const pkg = fake.orders.add(inputs)
      await poll()
      const [row] = await marketplace().listMarketplaceOrders({
        remote_order_number: pkg.orderNumber,
      })
      expect(row?.order_id).toBeTruthy()
      return { orderId: String(row?.order_id), rowId: String(row?.id), pkg }
    }

    const invoicesOf = (packageId: number) =>
      fake.invoiceWrites.filter((write) => write.packageId === packageId)

    const settings = (body: Record<string, unknown>) =>
      post("/admin/marketplaces/trendyol/listing-settings", body)

    beforeAll(async () => {
      fake = await startFakeTrendyol()
      process.env["TRENDYOL_BASE_URL"] = fake.url
    })

    afterAll(async () => {
      Reflect.deleteProperty(process.env, "TRENDYOL_BASE_URL")
      await fake.close()
    })

    beforeEach(async () => {
      await loadTrAddressFixture(container())
      owner = await createAdminUser(http, getContainer())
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
      const saved = await post("/admin/integrations/credentials/trendyol", {
        settings: { seller_id: fake.account.sellerId, test_mode: false },
        secrets: { api_key: fake.account.apiKey, api_secret: fake.account.apiSecret },
      })
      expect(saved.status).toBe(200)
      expect((await settings({ invoice_by: "external", invoice_delivery: "link" })).status).toBe(
        200
      )
    })

    it("sends an invoice made elsewhere: its number as Invoiced, then its PDF as a file", async () => {
      const { orderId, pkg } = await imported()
      const base = `/admin/orders/${orderId}/marketplace-packages`
      const pdf = (body: Buffer) =>
        settle(
          http.post(`${base}/invoice-file`, body, {
            headers: { ...owner.headers, "content-type": "application/pdf" },
          })
        )

      expect((await post(`${base}/picking`, {})).status).toBe(202)
      await push()
      const early = await pdf(PDF)
      expect(early.status).toBe(400)
      expect(JSON.stringify(early.data)).toContain("marketplaces.invoice_number_first")

      expect((await post(`${base}/invoice`, { invoice_number: "EXT2026000000001" })).status).toBe(
        202
      )
      const notPdf = await pdf(Buffer.from("not a pdf"))
      expect(notPdf.status).toBe(400)
      expect((await pdf(PDF)).status).toBe(202)
      for (let tries = 0; tries < 10 && invoicesOf(pkg.id).length === 0; tries += 1) {
        await push()
      }
      expect(fake.packageWrites.filter((w) => w.packageId === pkg.id).at(-1)).toMatchObject({
        status: "Invoiced",
        invoiceNumber: "EXT2026000000001",
      })
      const [sent] = invoicesOf(pkg.id)
      expect(sent).toMatchObject({ kind: "file", invoiceNumber: "EXT2026000000001" })
      expect(sent?.file?.bytes.equals(PDF)).toBe(true)

      // Sent once; a file after it is refused
      await push()
      expect(invoicesOf(pkg.id)).toHaveLength(1)
      const again = await pdf(PDF)
      expect(again.status).toBe(409)
      expect(JSON.stringify(again.data)).toContain("marketplaces.invoice_already_sent")
      const read = await http.get<{
        marketplace: {
          invoice_by: string
          invoice_docs: string[]
          packages: { invoice_doc: string | null; invoice_sent_at: string | null }[]
        }
      }>(base, { headers: owner.headers })
      expect(read.data.marketplace).toMatchObject({
        invoice_by: "external",
        invoice_docs: ["link", "file"],
      })
      expect(read.data.marketplace.packages[0]?.invoice_doc).toBe("file")
      expect(read.data.marketplace.packages[0]?.invoice_sent_at).toBeTruthy()
    })

    it("takes no number by hand where our e-invoice issues it", async () => {
      expect((await settings({ invoice_by: "ours" })).status).toBe(200)
      const unsupported = await settings({ invoice_delivery: "fax" })
      expect(unsupported.status).toBe(400)
      const { orderId } = await imported()
      const base = `/admin/orders/${orderId}/marketplace-packages`
      await post(`${base}/picking`, {})
      const typed = await post(`${base}/invoice`, { invoice_number: "EXT2026000000002" })
      expect(typed.status).toBe(409)
      expect(JSON.stringify(typed.data)).toContain("marketplaces.invoice_is_ours")
      const file = await settle(
        http.post(`${base}/invoice-file`, PDF, {
          headers: { ...owner.headers, "content-type": "application/pdf" },
        })
      )
      expect(file.status).toBe(409)
    })

    it("takes a line cancelled on Trendyol off the order, once (O6)", async () => {
      const { orderId, pkg } = await imported(2)
      const cancelled = pkg.lines[1]?.id ?? 0
      const itemsOf = async () => {
        const { data } = await container()
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({
            entity: "order",
            fields: ["items.quantity"],
            filters: { id: orderId },
          })
        // What still ships: a line lowered to 0 may stay listed or go
        return ((data[0] as { items?: { quantity: unknown }[] | null }).items ?? []).reduce(
          (sum, item) => sum + Number(item.quantity),
          0
        )
      }
      expect(await itemsOf()).toBe(2)

      fake.orders.cancelLines(pkg.id, [cancelled])
      await poll()
      expect(await itemsOf()).toBe(1)
      const [line] = await marketplace().listMarketplaceOrderLines({
        remote_line_id: String(cancelled),
      })
      expect(line?.cancelled_quantity).toBe(1)

      // Read again: no second edit
      fake.orders.touch(pkg.id)
      await poll()
      expect(await itemsOf()).toBe(1)
      const issues = await marketplace().listMarketplaceIssues({
        trigger_type: "order_cancelled_after_pick",
      })
      expect(issues).toEqual([])
    })

    it("finds a marketplace buyer and erases them once nothing is left to ship (D6)", async () => {
      const { orderId, rowId, pkg } = await imported()
      const search = (body: Record<string, unknown>) =>
        post<{ orders: BuyerOrder[] }>("/admin/marketplace-buyers/search", body)

      const byPhone = await search({ phone: "+90 555 111 22 33" })
      expect(byPhone.status).toBe(200)
      expect(byPhone.data.orders.map((each) => each.order_id)).toContain(orderId)
      const byName = await search({ name: "deneme ALICI", order_number: pkg.orderNumber })
      expect(byName.data.orders).toEqual([
        expect.objectContaining({
          order_id: orderId,
          remote_order_number: pkg.orderNumber,
          name_hint: "D*** A***",
          erased: false,
        }),
      ])
      expect(JSON.stringify(byName.data)).not.toMatch(/Deneme|Alıcı|5551112233/)
      const stranger = await search({ name: "Mehmet Kaya", order_number: pkg.orderNumber })
      expect(stranger.data.orders).toEqual([])
      expect((await search({ name: "Deneme" })).status).toBe(400)

      const open = await post("/admin/marketplace-buyers/erase", { order_ids: [orderId] })
      expect(open.status).toBe(409)
      expect(JSON.stringify(open.data)).toContain("legal.erasure_marketplace_open")
      const notOurs = await post("/admin/marketplace-buyers/erase", { order_ids: ["order_x"] })
      expect(notOurs.status).toBe(400)

      const packages = await marketplace().listMarketplacePackages({ marketplace_order_id: rowId })
      for (const each of packages) {
        await marketplace().updateMarketplacePackages({ id: each.id, stage: "delivered" })
      }
      const bare = await settle(
        http.post(
          "/admin/marketplace-buyers/erase",
          { order_ids: [orderId] },
          {
            headers: owner.plain,
          }
        )
      )
      expect(bare.status).toBe(428)
      const erased = await post<{ erased: { orders: number } }>("/admin/marketplace-buyers/erase", {
        order_ids: [orderId],
      })
      expect(erased.status).toBe(200)
      expect(erased.data.erased.orders).toBe(1)

      const { data } = await container()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "order",
          fields: ["shipping_address.first_name", "shipping_address.phone", "total"],
          filters: { id: orderId },
        })
      const order = data[0] as { shipping_address: { first_name: string; phone: string | null } }
      expect(order.shipping_address.first_name).toBe("Anonim")
      expect(order.shipping_address.phone ?? null).toBeNull()
      const after = await search({ phone: "05551112233" })
      expect(after.data.orders.map((each) => each.order_id)).not.toContain(orderId)
    })
  },
})
