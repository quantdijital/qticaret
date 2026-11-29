import { randomBytes, randomUUID } from "node:crypto"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeParasut } from "@qticaret/testing"
import type { FakeParasut } from "@qticaret/testing"
import { issueInvoices } from "../../src/jobs/einvoice-issue"
import { EINVOICE_MODULE } from "../../src/modules/einvoice"
import type EinvoiceModuleService from "../../src/modules/einvoice/service"
import { advanceOrder } from "../../src/scripts/seed/orders/advance"
import { placeOrder } from "../../src/scripts/seed/orders/place"
import { queueSaleInvoice } from "../../src/workflows/einvoice/queue-invoices"
import { createAdminUser } from "../helpers/admin"
import { eventually } from "../helpers/eventually"
import type { HttpClient } from "../helpers/http"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(180 * 1000)

const ENV = ["PARASUT_CLIENT_ID", "PARASUT_CLIENT_SECRET", "PARASUT_BASE_URL"] as const
const minutesLater = (minutes: number) => new Date(Date.now() + minutes * 60_000)

interface OrderInvoices {
  invoices: { id: string; kind: string; status: string; provider: string }[]
  sale_hold?: { reason: string } | null
}

/**
 * A sale in another currency (docs/24 §3 D1-7): never issued by the
 * shop's program here, it waits as an external invoice ("faturayı dış
 * programda kesin") and staff write it back; the draft still refuses it
 * (`einvoice.currency_unsupported`). The order is the demo region's,
 * moved to dollars in the database: the queue reads only its currency.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const client = { clientId: "test-platform", clientSecret: randomBytes(16).toString("hex") }
    const user = { username: "test@example.com", password: randomBytes(16).toString("hex") }
    let parasut: FakeParasut
    let shop: StockShop
    let owner: { headers: Record<string, string> }
    let variantId: string

    const invoices = () => getContainer().resolve<EinvoiceModuleService>(EINVOICE_MODULE)
    const invoiceOf = async (orderId: string) =>
      (await invoices().listInvoices({ order_id: orderId }))[0]
    const orderPage = async (orderId: string) =>
      (
        await http.get<OrderInvoices>(`/admin/invoices?order_id=${orderId}`, {
          headers: owner.headers,
        })
      ).data
    const order = () =>
      placeOrder(getContainer(), {
        regionId: shop.regionId,
        salesChannelId: shop.salesChannelId,
        shippingOptionId: shop.shippingOptionId,
        items: [{ variant_id: variantId, quantity: 1 }],
        email: "jane@example.com",
        address: { first_name: "Jane", last_name: "Doe", address_1: "Demo Street 1" },
      })
    const inDollars = (orderId: string) =>
      getContainer()
        .resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
        .raw(`update "order" set currency_code = 'usd' where id = ?`, [orderId])

    beforeAll(async () => {
      parasut = await startFakeParasut(client, user)
      Object.assign(process.env, {
        PARASUT_CLIENT_ID: client.clientId,
        PARASUT_CLIENT_SECRET: client.clientSecret,
        PARASUT_BASE_URL: parasut.url,
      })
    })

    afterAll(async () => {
      for (const name of ENV) {
        Reflect.deleteProperty(process.env, name)
      }
      await parasut.close()
    })

    beforeEach(async () => {
      const container = getContainer()
      await loadTrAddressFixture(container)
      shop = await stockShop(container)
      owner = await createAdminUser(http, container)
      variantId = (await stockedProduct(container, shop, `doviz-${String(Date.now())}`, 10, 90))
        .variantId
      await http.post(
        "/admin/einvoice/parasut",
        { company_id: parasut.companyId, code: parasut.issueCode() },
        { headers: owner.headers }
      )
      await http.post(
        "/admin/platform-settings/invoicing",
        { provider: "parasut", trigger: "placed" },
        { headers: owner.headers }
      )
    })

    it("queues a dollar sale for the shop's own program, never issues it, and takes it written back", async () => {
      const orderId = await order()
      await inDollars(orderId)
      const unpaid = await orderPage(orderId)
      await advanceOrder(getContainer(), orderId, "to_ship")
      const queued = await eventually(() => invoiceOf(orderId), Boolean)
      for (let minute = 0; minute < 4; minute++) {
        await issueInvoices(getContainer(), minutesLater(minute * 2))
      }
      const untouched = await invoiceOf(orderId)
      const again = await queueSaleInvoice(getContainer(), orderId, "paid")
      const page = await orderPage(orderId)
      const id = queued?.id ?? ""
      const draft = await http.get<{ draft: unknown; problems: string[] }>(
        `/admin/invoices/${id}/draft`,
        { headers: owner.headers }
      )
      const written = await http.post<{ changed: boolean }>(
        `/admin/invoices/${id}/issued`,
        {
          number: "ABC2026000000777",
          uuid: randomUUID(),
          document_type: "e_archive",
          issued_at: new Date().toISOString(),
        },
        { headers: owner.headers }
      )

      expect(unpaid.sale_hold).toMatchObject({ reason: "awaiting_payment" })
      expect(queued).toMatchObject({ kind: "sale", provider: "external", status: "pending" })
      expect(untouched).toMatchObject({ provider: "external", status: "pending", attempts: 0 })
      expect(again).toBe("already")
      expect(page.sale_hold ?? null).toBeNull()
      expect(page.invoices).toEqual([
        expect.objectContaining({ kind: "sale", provider: "external", status: "pending" }),
      ])
      expect(draft.data).toMatchObject({ draft: null })
      expect(draft.data.problems).toContain("einvoice.currency_unsupported")
      expect(written.status).toBe(200)
      expect(await invoiceOf(orderId)).toMatchObject({
        status: "issued",
        number: "ABC2026000000777",
      })
    })

    it("still issues a lira sale through the shop's program", async () => {
      const orderId = await order()
      await advanceOrder(getContainer(), orderId, "to_ship")
      const queued = await eventually(() => invoiceOf(orderId), Boolean)

      expect(queued).toMatchObject({ kind: "sale", provider: "parasut" })
    })
  },
})
