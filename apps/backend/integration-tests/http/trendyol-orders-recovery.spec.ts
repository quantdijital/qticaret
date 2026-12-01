import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Knex } from "@medusajs/framework/mikro-orm/knex"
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
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"

jest.setTimeout(240 * 1000)

/**
 * T-P5 after the PR #644 verification: a run that died between placing an
 * order and writing it on the row leaves the row `importing` with no order;
 * a later run takes the stale claim (C1-2), finds the order by its mark and
 * binds it, never a second (C1-1, C1-3). A failed import is counted and
 * waits (low). A marketplace order takes no return request here (O7).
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
    const knex = () => container().resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
    const poll = async () =>
      pollOrdersLocked(container(), "trendyol", await openAdapter(container(), "trendyol"), 5)

    const rowOf = async (number: string) => {
      const [row] = await marketplace().listMarketplaceOrders({ remote_order_number: number })
      return row
    }

    const placedFor = async (number: string) =>
      (
        await knex().raw<{ rows: { id: string }[] }>(
          `SELECT id FROM "order" WHERE deleted_at IS NULL
             AND metadata -> 'marketplace' ->> 'remote_order_number' = ?`,
          [number]
        )
      ).rows.map((row) => row.id)

    const openOrder = async () => {
      const barcode = `TP5R-${String(Date.now())}`
      const product = await stockedProduct(container(), shop, `tp5r-${barcode.toLowerCase()}`, 10)
      await marketplace().createMarketplaceListings({
        channel: "trendyol",
        product_id: product.productId,
        variant_id: product.variantId,
        remote_key: barcode,
        barcode,
        status: "active",
      })
      const pkg = fake.orders.add([{ barcode, amount: 100 }])
      await poll()
      const row = await rowOf(pkg.orderNumber)
      expect(row?.state).toBe("open")
      return { pkg, row: row as { id: string; order_id: string } }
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

    it("binds the order a dead run placed instead of placing a second", async () => {
      const { pkg, row } = await openOrder()
      // The run died after placing the order, before writing it on the row
      await knex().raw(
        `UPDATE marketplace_order SET state = 'importing', order_id = NULL,
           updated_at = now() - interval '20 minutes' WHERE id = ?`,
        [row.id]
      )
      expect(
        await marketplace().ordersToRetry("trendyol", {
          staleBefore: new Date(Date.now() - 15 * 60_000),
          maxAttempts: 10,
          take: 100,
        })
      ).toContainEqual(expect.objectContaining({ id: row.id }))
      await poll()

      const again = await rowOf(pkg.orderNumber)
      expect(again?.state).toBe("open")
      expect(again?.order_id).toBe(row.order_id)
      expect(await placedFor(pkg.orderNumber)).toEqual([row.order_id])
    })

    it("counts a failed import and waits before the next claim", async () => {
      const { row } = await openOrder()
      expect(await marketplace().noteOrderAttempt(row.id, true)).toBe(1)
      expect(await marketplace().noteOrderAttempt(row.id, true)).toBe(2)
      const [failed] = await marketplace().listMarketplaceOrders({ id: row.id })
      expect(failed?.state).toBe("failed")
      expect(new Date(String(failed?.retry_after)).getTime()).toBeGreaterThan(Date.now())
      const stale = new Date(Date.now() - 15 * 60_000)
      expect(await marketplace().claimOrderImport(row.id, stale)).toBeNull()
      // Other files' orders share the database: only this row is asked about
      const waiting = await marketplace().ordersToRetry("trendyol", {
        staleBefore: stale,
        maxAttempts: 10,
        take: 100,
      })
      expect(waiting.map((each) => each.id)).not.toContain(row.id)

      await knex().raw(
        `UPDATE marketplace_order SET retry_after = now() - interval '1 minute' WHERE id = ?`,
        [row.id]
      )
      expect(await marketplace().claimOrderImport(row.id, stale)).toEqual({
        id: row.id,
        order_id: row.order_id,
      })
    })

    it("cancels once, refunds through the system provider only, and finishes a half-written cancel", async () => {
      const { pkg, row } = await openOrder()
      fake.orders.cancel(pkg.id)
      await poll()
      expect((await rowOf(pkg.orderNumber))?.state).toBe("cancelled")
      const { data } = await container()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "order",
          fields: [
            "status",
            "payment_collections.payments.provider_id",
            "payment_collections.payments.refunds.amount",
          ],
          filters: { id: row.order_id },
        })
      const order = data[0] as {
        status: string
        payment_collections: {
          payments: { provider_id: string; refunds: { amount: unknown }[] }[]
        }[]
      }
      expect(order.status).toBe("canceled")
      // Medusa's cancel refunds what was "collected": the system provider, no money moves here
      const payments = order.payment_collections.flatMap((collection) => collection.payments)
      expect(payments.map((payment) => payment.provider_id)).toEqual(["pp_system_default"])

      // The order was cancelled but the row not written: the next read finishes it, no second cancel
      await knex().raw(`UPDATE marketplace_order SET state = 'open' WHERE id = ?`, [row.id])
      await poll()
      expect((await rowOf(pkg.orderNumber))?.state).toBe("cancelled")
    })

    it("refuses a return request on a marketplace order, 409", async () => {
      const { row } = await openOrder()
      const refused = await settle(
        http.post(
          `/admin/orders/${row.order_id}/return-requests`,
          { kind: "refund", reason: "other", items: [] },
          { headers }
        )
      )
      expect(refused.status).toBe(409)
    })
  },
})
