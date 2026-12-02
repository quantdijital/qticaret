import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createOrderFulfillmentWorkflow,
  createOrderShipmentWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
} from "@medusajs/medusa/core-flows"
import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { isConflictError } from "../../src/lib/errors"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { RETURN_REQUESTS_MODULE } from "../../src/modules/return-requests"
import type ReturnRequestsModuleService from "../../src/modules/return-requests/service"
import { openAdapter } from "../../src/workflows/marketplace/adapters"
import { runClaims } from "../../src/workflows/marketplace/claims-run"
import { pollOrdersLocked } from "../../src/workflows/marketplace/orders-poll"
import { sendSellerCancels } from "../../src/workflows/marketplace/seller-cancel"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(240 * 1000)

interface PackagesBody {
  marketplace: { packages: { id: string; lines: { id: string }[]; cancel_pending: boolean }[] }
}
interface ClaimsBody {
  claims: { id: string; status: string; items: { customer_note: string | null }[] }[]
}

/**
 * T-P8: the seller's cancel ("Tedarik edilemedi") sent once, the order
 * lowered; a buyer's claim read, approved (our return request, refunded on
 * the system provider: no money moves) or rejected with the marketplace's
 * reason; one the marketplace accepted by itself not restocked; the bell
 * twelve hours before the 48-hour deadline.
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
    const post = <T = Record<string, unknown>>(
      url: string,
      body: unknown,
      headers = owner.headers
    ) => settle(http.post<T>(url, body, { headers }))

    /** A job's run; a subscriber's run holding the key is waited out. */
    const locked = async (run: () => Promise<unknown>) => {
      for (let tries = 0; tries < 20; tries += 1) {
        try {
          await run()
          return
        } catch (error) {
          if (!isConflictError(error)) {
            throw error
          }
          await new Promise((resolve) => setTimeout(resolve, 250))
        }
      }
    }
    const poll = async () => pollOrdersLocked(container(), "trendyol", await adapter(), 5)
    const claimsRun = async () =>
      locked(async () => runClaims(container(), "trendyol", await adapter()))
    const cancelsRun = async () =>
      locked(async () => sendSellerCancels(container(), "trendyol", await adapter()))

    const imported = async (lines = 1) => {
      const inputs = []
      for (let index = 0; index < lines; index += 1) {
        serial++
        const barcode = `TP8-${String(serial)}-${String(Date.now())}`
        const product = await stockedProduct(container(), shop, `tp8-${barcode.toLowerCase()}`, 5)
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
      return { orderId: String(row?.order_id), pkg }
    }

    const query = () => container().resolve(ContainerRegistrationKeys.QUERY)
    const unitsOf = async (orderId: string) => {
      const { data } = await query().graph({
        entity: "order",
        fields: ["items.quantity"],
        filters: { id: orderId },
      })
      return ((data[0] as { items?: { quantity: unknown }[] | null }).items ?? []).reduce(
        (sum, item) => sum + Number(item.quantity),
        0
      )
    }

    /** The order packed, shipped and delivered in Medusa: its lines can come back. */
    const delivered = async (orderId: string) => {
      const { data } = await query().graph({
        entity: "order",
        fields: ["items.id", "items.quantity"],
        filters: { id: orderId },
      })
      const items = (data[0] as { items: { id: string; quantity: unknown }[] }).items.map(
        (item) => ({ id: item.id, quantity: Number(item.quantity) })
      )
      const { result } = await createOrderFulfillmentWorkflow(container()).run({
        input: { order_id: orderId, items },
      })
      await createOrderShipmentWorkflow(container()).run({
        input: { order_id: orderId, fulfillment_id: result.id, items },
      })
      await markOrderFulfillmentAsDeliveredWorkflow(container()).run({
        input: { orderId, fulfillmentId: result.id },
      })
    }

    const claimRow = async (remoteId: string) => {
      const [row] = await marketplace().listMarketplaceClaims({ remote_claim_id: remoteId })
      expect(row).toBeTruthy()
      return row as unknown as {
        id: string
        status: string
        auto_accepted: boolean
        record_state: string | null
        deadline_alerted_at: Date | null
      }
    }
    const decide = (id: string, body: Record<string, unknown>, headers = owner.headers) =>
      post(`/admin/marketplaces/trendyol/claims/${id}/decide`, body, headers)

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
    })

    it("cancels an unsupplied line once and lowers the order", async () => {
      const { orderId, pkg } = await imported(2)
      const base = `/admin/orders/${orderId}/marketplace-packages`
      const read = await http.get<PackagesBody>(base, { headers: owner.headers })
      const ours = read.data.marketplace.packages[0]
      const line = ours?.lines[1]?.id ?? ""
      const body = { package_id: ours?.id, line_ids: [line], reason: "out_of_stock" }

      // O3: a kept request without lines is not sent, and does not hold the queue
      await marketplace().updateMarketplacePackages({
        id: ours?.id ?? "",
        cancel_request: {},
      })
      await cancelsRun()
      expect(fake.claims.writes.filter((w) => w.packageId === pkg.id)).toEqual([])

      expect((await post(base + "/cancel", body)).status).toBe(202)
      const twice = await post(base + "/cancel", body)
      expect(twice.status).toBe(409)
      expect(JSON.stringify(twice.data)).toContain("marketplaces.cancel_pending")
      expect((await post(base + "/cancel", { ...body, reason: "whim" })).status).toBe(400)

      await cancelsRun()
      await cancelsRun()
      const sent = fake.claims.writes.filter(
        (w) => w.kind === "unsupplied" && w.packageId === pkg.id
      )
      expect(sent).toHaveLength(1)
      expect(sent[0]?.lines).toEqual([{ lineId: pkg.lines[1]?.id, quantity: 1 }])
      expect(await unitsOf(orderId)).toBe(1)
      const after = await http.get<PackagesBody>(base, { headers: owner.headers })
      expect(after.data.marketplace.packages[0]?.cancel_pending).toBe(false)
    })

    it("approves a claim: the return recorded and refunded on the system provider", async () => {
      const { orderId, pkg } = await imported()
      await delivered(orderId)
      const claim = fake.claims.add(pkg.orderNumber, [{ lineId: pkg.lines[0]?.id ?? 0 }])
      await claimsRun()
      const row = await claimRow(claim.id)
      expect(row.status).toBe("waiting")

      const list = await http.get<ClaimsBody>("/admin/marketplaces/trendyol/claims", {
        headers: owner.headers,
      })
      expect(list.data.claims.map((each) => each.id)).toContain(row.id)
      const readonly = await createAdminUser(http, getContainer(), "readonly")
      const plain = await http.get<ClaimsBody>("/admin/marketplaces/trendyol/claims", {
        headers: readonly.headers,
      })
      const seen = plain.data.claims.find((each) => each.id === row.id)
      expect(seen?.items[0]?.customer_note).toBeNull()
      expect((await decide(row.id, { decision: "approve" }, readonly.headers)).status).toBe(403)

      expect((await decide(row.id, { decision: "approve", text: "x" })).status).toBe(400)
      expect((await decide(row.id, { decision: "approve", restock: true })).status).toBe(202)
      expect((await decide(row.id, { decision: "approve" })).status).toBe(409)
      for (
        let tries = 0;
        tries < 4 && (await claimRow(claim.id)).record_state !== "done";
        tries++
      ) {
        await claimsRun()
      }
      expect(fake.claims.writes.filter((w) => w.claimId === claim.id)).toEqual([
        expect.objectContaining({ kind: "approve" }),
      ])
      expect(await claimRow(claim.id)).toMatchObject({ status: "approved", record_state: "done" })

      const requests = await container()
        .resolve<ReturnRequestsModuleService>(RETURN_REQUESTS_MODULE)
        .listReturnRequests({ order_id: orderId })
      expect(requests).toHaveLength(1)
      expect(requests[0]).toMatchObject({ status: "refunded", note: `marketplace-claim:${row.id}` })
      const { data } = await query().graph({
        entity: "order",
        fields: [
          "payment_collections.payments.provider_id",
          "payment_collections.payments.refunds.id",
        ],
        filters: { id: orderId },
      })
      const payments = (
        data[0] as {
          payment_collections: { payments: { provider_id: string; refunds: unknown[] }[] }[]
        }
      ).payment_collections.flatMap((each) => each.payments)
      expect(payments.every((each) => each.provider_id === "pp_system_default")).toBe(true)
      expect(payments.flatMap((each) => each.refunds).length).toBeGreaterThan(0)

      // O2: our claim's request is not rejected or taken back by hand
      const requestId = requests[0]?.id ?? ""
      for (const step of ["reject", "cancel"]) {
        const byHand = await post(`/admin/return-requests/${requestId}/${step}`, {})
        expect(byHand.status).toBe(409)
      }

      // O1: the buyer erased, their note goes and is not written again
      const [order] = await marketplace().listMarketplaceOrders({ order_id: orderId })
      const packages = await marketplace().listMarketplacePackages({
        marketplace_order_id: order?.id ?? "",
      })
      for (const each of packages) {
        await marketplace().updateMarketplacePackages({ id: each.id, stage: "delivered" })
      }
      const erased = await post("/admin/marketplace-buyers/erase", { order_ids: [orderId] })
      expect(erased.status).toBe(200)
      fake.claims.setStatus(claim.id, "Accepted")
      await claimsRun()
      const [kept] = await marketplace().listMarketplaceClaims({ remote_claim_id: claim.id })
      const notes = (kept?.items as unknown as { customer_note: string | null }[]).map(
        (item) => item.customer_note
      )
      expect(notes).toEqual([null])
      expect(kept?.erased_at).toBeTruthy()
    })

    it("rejects a claim with the marketplace's reason; takes one accepted by itself", async () => {
      const { orderId, pkg } = await imported()
      await delivered(orderId)
      const lineId = pkg.lines[0]?.id ?? 0
      const rejected = fake.claims.add(pkg.orderNumber, [{ lineId }])
      const auto = fake.claims.add(pkg.orderNumber, [{ lineId }])
      await claimsRun()
      const row = await claimRow(rejected.id)

      expect((await decide(row.id, { decision: "reject", reason_id: "1651" })).status).toBe(400)
      const text = "Ürün kullanılmış olarak geldi"
      expect((await decide(row.id, { decision: "reject", reason_id: "1651", text })).status).toBe(
        202
      )
      fake.claims.setStatus(auto.id, "Accepted", true)
      await claimsRun()
      await claimsRun()

      expect(fake.claims.writes.filter((w) => w.claimId === rejected.id)).toEqual([
        expect.objectContaining({ kind: "reject", reasonId: "1651", description: text }),
      ])
      expect((await claimRow(rejected.id)).status).toBe("rejected")
      expect(await claimRow(auto.id)).toMatchObject({ status: "approved", auto_accepted: true })
      expect(fake.claims.writes.filter((w) => w.claimId === auto.id)).toEqual([])
    })

    it("rings the bell once, twelve hours before the 48-hour deadline", async () => {
      const { pkg } = await imported()
      const claim = fake.claims.add(pkg.orderNumber, [{ lineId: pkg.lines[0]?.id ?? 0 }])
      await claimsRun()
      const row = await claimRow(claim.id)
      expect(row.deadline_alerted_at).toBeNull()
      await marketplace().updateMarketplaceClaims({
        id: row.id,
        // The sync keeps waiting_since and counts the deadline from it
        waiting_since: new Date(Date.now() - 47 * 60 * 60 * 1000),
        deadline_at: new Date(Date.now() + 60 * 60 * 1000),
      })
      await claimsRun()
      const alerted = (await claimRow(claim.id)).deadline_alerted_at
      expect(alerted).toBeTruthy()
      await claimsRun()
      expect((await claimRow(claim.id)).deadline_alerted_at).toEqual(alerted)
    })
  },
})
