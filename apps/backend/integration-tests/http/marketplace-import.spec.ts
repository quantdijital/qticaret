import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import {
  fakeMarketplaceCatalog,
  seedN11Catalog,
  startFakeN11,
  startFakeTrendyol,
} from "@qticaret/testing"
import type { FakeN11, FakeTrendyol } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import {
  MARKETPLACES_N11,
  MARKETPLACES_TRENDYOL,
} from "../../src/modules/platform-settings/features"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"

jest.setTimeout(240 * 1000)

interface Answer {
  message?: string
  [key: string]: unknown
}

interface Run {
  id: string
  status: string
  counts: Record<string, number>
  skipped_rows: number
}

interface Item {
  id: string
  remote_key: string
  decision: string
  reason_code: string
  action: string | null
  status: string
  product_id: string | null
  target_product_id: string | null
  warnings: string[]
}

const ACTIVE = ["queued", "scanning", "importing"]

/**
 * The product import (adr/0092 Ek 2026-12-03) against the fake
 * marketplaces' catalogue: a scan classifies without writing, the shop
 * resolves a conflict and chooses, the import makes and links products
 * with their listings adopted, a second scan sees them linked (nothing
 * made twice); the package's product limit refuses a start; a channel off
 * is a missing route; N11 the same way by stock code.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let trendyol: FakeTrendyol
    let n11: FakeN11

    managedForThisFile()

    const marketplace = () => getContainer().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const call = (channel: string) => ({
      get: (path: string) =>
        settle(
          http.get<Answer>(`/admin/marketplaces/${channel}${path}`, { headers: owner.headers })
        ),
      post: (path: string, body: unknown) =>
        settle(
          http.post<Answer>(`/admin/marketplaces/${channel}${path}`, body, {
            headers: owner.headers,
          })
        ),
    })

    const plan = async (flags: Record<string, boolean>, products: number | null = null) => {
      const pushed = await settle(
        http.post(
          "/hooks/control-plane/plan",
          signed(doc(nextSerial(), { limits: { ...NO_LIMITS, products }, platform_flags: flags }))
        )
      )
      expect(pushed.status).toBe(200)
    }

    const connectTrendyol = async (products: number | null = null) => {
      await plan({ [MARKETPLACES_TRENDYOL]: true }, products)
      const saved = await settle(
        http.post(
          "/admin/integrations/credentials/trendyol",
          {
            settings: { seller_id: trendyol.account.sellerId, test_mode: false },
            secrets: { api_key: trendyol.account.apiKey, api_secret: trendyol.account.apiSecret },
          },
          { headers: owner.headers }
        )
      )
      expect(saved.status).toBe(200)
    }

    /** A product of ours with these barcodes, one variant each. */
    const ours = async (handle: string, barcodes: string[]) => {
      const { result } = await createProductsWorkflow(getContainer()).run({
        input: {
          products: [
            {
              title: handle,
              handle,
              status: "published",
              options: [{ title: "Boy", values: barcodes.map((_, index) => `B${String(index)}`) }],
              variants: barcodes.map((barcode, index) => ({
                title: barcode,
                sku: `OURS-${barcode}`,
                barcode,
                options: { Boy: `B${String(index)}` },
                prices: [{ currency_code: "try", amount: 100 }],
              })),
            },
          ],
        },
      })
      const product = result[0]
      if (!product) throw new Error("no product")
      return product.id
    }

    const finished = async (channel: string, runId: string): Promise<Run> => {
      for (let attempt = 0; attempt < 600; attempt++) {
        const run = (await call(channel).get(`/imports/${runId}`)).data["run"] as Run
        if (!ACTIVE.includes(run.status)) return run
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
      throw new Error("import run did not finish")
    }

    const scan = async (channel: string): Promise<Run> => {
      const started = await call(channel).post("/imports", {})
      expect(started.status).toBe(202)
      const run = await finished(channel, (started.data["run"] as Run).id)
      expect(run.status).toBe("ready")
      return run
    }

    const items = async (channel: string, runId: string) => {
      const answer = await call(channel).get(`/imports/${runId}/items?limit=200`)
      expect(answer.status).toBe(200)
      return answer.data["items"] as Item[]
    }

    const byKey = (list: Item[], key: string) => {
      const found = list.find((item) => item.remote_key === key)
      if (!found) throw new Error(`no item ${key}`)
      return found
    }

    /** Everything to be created skipped but `keep`. */
    const keepCreates = async (channel: string, runId: string, list: Item[], keep: string[]) => {
      const skip = list
        .filter((item) => item.action === "create" && !keep.includes(item.remote_key))
        .map((item) => item.id)
      if (skip.length > 0) {
        const answer = await call(channel).post(`/imports/${runId}/items`, {
          ids: skip,
          action: "skip",
        })
        expect(answer.status).toBe(200)
      }
    }

    beforeAll(async () => {
      trendyol = await startFakeTrendyol()
      n11 = await startFakeN11()
      process.env["TRENDYOL_BASE_URL"] = trendyol.url
      process.env["N11_BASE_URL"] = n11.url
    })

    afterAll(async () => {
      Reflect.deleteProperty(process.env, "TRENDYOL_BASE_URL")
      Reflect.deleteProperty(process.env, "N11_BASE_URL")
      await trendyol.close()
      await n11.close()
    })

    beforeEach(async () => {
      owner = await createAdminUser(http, getContainer())
    })

    it("scans, resolves, imports and sees the import again as linked", async () => {
      // A retried test seeds anew: its own codes, the earlier ones only more to skip
      const p = `T${String(Date.now()).slice(-6)}`
      await connectTrendyol()
      trendyol.listings.seedCatalog(fakeMarketplaceCatalog(p), new URL(trendyol.url).origin)
      const knife = await ours("our-knife", [`${p}00300`])
      const camp = await ours("our-camp", [`${p}00200`])

      const run = await scan("trendyol")
      expect(run.skipped_rows).toBeGreaterThanOrEqual(1)
      expect(await marketplace().listMarketplaceListings({ channel: "trendyol" })).toHaveLength(0)
      const list = await items("trendyol", run.id)
      expect(byKey(list, `${p}003-MAIN`)).toMatchObject({
        decision: "link",
        reason_code: "all_matched",
        target_product_id: knife,
      })
      const partial = byKey(list, `${p}002-MAIN`)
      expect(partial).toMatchObject({ decision: "conflict", reason_code: "partial_match" })
      expect(byKey(list, `${p}X2-MAIN`).reason_code).toBe("missing_identifiers")

      // The conflict solved by naming the product; two to make; the rest left
      const solved = await call("trendyol").post(`/imports/${run.id}/items`, {
        ids: [partial.id],
        action: "link",
        target_product_id: camp,
      })
      expect(solved.status).toBe(200)
      const tooMany = await call("trendyol").post(`/imports/${run.id}/items`, {
        ids: [partial.id, byKey(list, `${p}003-MAIN`).id],
        action: "link",
        target_product_id: camp,
      })
      expect([tooMany.status, tooMany.data.message]).toEqual([
        400,
        "marketplaces.import_target_single",
      ])
      await keepCreates("trendyol", run.id, list, [`${p}001-MAIN`, `${p}X5-MAIN`])
      // The confirm dialog's numbers: by the filter's count and in the run's counts
      const creating = await call("trendyol").get(`/imports/${run.id}/items?action=create&limit=1`)
      expect(creating.data["count"]).toBe(2)
      const reviewed = (await call("trendyol").get(`/imports/${run.id}`)).data["run"] as Run & {
        counts: { by_action: Record<string, number> }
      }
      expect(reviewed.counts.by_action).toMatchObject({ create: 2, link: 2 })

      const started = await call("trendyol").post(`/imports/${run.id}/start`, {})
      expect(started.status).toBe(202)
      const done = await finished("trendyol", run.id)
      expect(done.status).toBe("done")

      const after = await items("trendyol", run.id)
      const shirt = byKey(after, `${p}001-MAIN`)
      expect(shirt.status).toBe("done")
      const made = await getContainer()
        .resolve(Modules.PRODUCT)
        .retrieveProduct(shirt.product_id ?? "", { relations: ["variants"] })
      expect(made.status).toBe("draft")
      expect(made.variants).toHaveLength(6)
      const adopted = await marketplace().listMarketplaceListings({ product_id: made.id })
      expect(adopted).toHaveLength(6)
      expect(adopted[0]).toMatchObject({ remote_group_id: `${p}001-MAIN` })
      expect(adopted[0]?.price_override).toEqual({ sale_price: 24_990 })

      expect(byKey(after, `${p}003-MAIN`)).toMatchObject({ status: "done", product_id: knife })
      expect(byKey(after, `${p}002-MAIN`)).toMatchObject({ status: "done", product_id: camp })
      expect(byKey(after, `${p}002-MAIN`).warnings).toContain("variant_unmatched")
      expect(byKey(after, `${p}X5-MAIN`).warnings).toContain("image_failed")
      const linked = await marketplace().listMarketplaceListings({ product_id: [knife, camp] })
      expect(linked.map((row) => row.remote_key).sort()).toEqual([`${p}00200`, `${p}00300`])

      const issues = await call("trendyol").get("/issues")
      expect(JSON.stringify(issues.data)).toContain("import_image_failed")
      const bells = await getContainer()
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ trigger_type: "marketplaces.import_finished" })
      expect(bells.length).toBeGreaterThanOrEqual(1)

      // Again: what was made or linked is linked now, nothing is made twice
      const listingsBefore = (await marketplace().listMarketplaceListings({ channel: "trendyol" }))
        .length
      const second = await scan("trendyol")
      const seen = await items("trendyol", second.id)
      expect(byKey(seen, `${p}001-MAIN`)).toMatchObject({
        decision: "skip",
        reason_code: "already_linked",
      })
      expect(byKey(seen, `${p}003-MAIN`).reason_code).toBe("already_linked")
      await keepCreates("trendyol", second.id, seen, [])
      const nothing = await call("trendyol").post(`/imports/${second.id}/start`, {})
      expect([nothing.status, nothing.data.message]).toEqual([
        400,
        "marketplaces.import_nothing_selected",
      ])
      expect(await marketplace().listMarketplaceListings({ channel: "trendyol" })).toHaveLength(
        listingsBefore
      )
    })

    it("refuses a start past the package's product limit", async () => {
      const q = `L${String(Date.now()).slice(-6)}`
      await connectTrendyol(1)
      trendyol.listings.seedCatalog(fakeMarketplaceCatalog(q), new URL(trendyol.url).origin)
      const run = await scan("trendyol")
      const list = await items("trendyol", run.id)
      await keepCreates("trendyol", run.id, list, [`${q}003-MAIN`, `${q}009-MAIN`])
      const refused = await call("trendyol").post(`/imports/${run.id}/start`, {})
      expect([refused.status, refused.data.message]).toEqual([
        403,
        "marketplaces.import_plan_limit",
      ])
      const percent = await call("trendyol").post(`/imports/${run.id}/start`, {
        price_rule: "percent",
      })
      expect([percent.status, percent.data.message]).toEqual([
        400,
        "marketplaces.import_percent_required",
      ])
      // One run a channel works at a time
      await marketplace().createMarketplaceImportRuns({
        channel: "trendyol",
        status: "importing",
        heartbeat_at: new Date(),
      })
      const again = await call("trendyol").post("/imports", {})
      expect([again.status, again.data.message]).toEqual([409, "marketplaces.import_active"])
    })

    it("is a missing route while the channel is off", async () => {
      await plan({ [MARKETPLACES_TRENDYOL]: false })
      expect((await call("trendyol").get("/imports/current")).status).toBe(404)
      expect((await call("trendyol").post("/imports", {})).status).toBe(404)
    })

    it("imports an N11 product keyed by its stock code", async () => {
      await plan({ [MARKETPLACES_N11]: true })
      const saved = await settle(
        http.post(
          "/admin/integrations/credentials/n11",
          {
            settings: { shipment_template: "Standart Kargo", preparing_days: 2 },
            secrets: { app_key: n11.account.appKey, app_secret: n11.account.appSecret },
          },
          { headers: owner.headers }
        )
      )
      expect(saved.status).toBe(200)
      seedN11Catalog(n11.products, fakeMarketplaceCatalog("IMN"), new URL(n11.url).origin)
      const run = await scan("n11")
      const list = await items("n11", run.id)
      await keepCreates("n11", run.id, list, ["IMN003-MAIN"])
      const started = await call("n11").post(`/imports/${run.id}/start`, {
        import_stock: false,
        keep_marketplace_prices: false,
      })
      expect(started.status).toBe(202)
      expect((await finished("n11", run.id)).status).toBe("done")
      const item = byKey(await items("n11", run.id), "IMN003-MAIN")
      expect(item.status).toBe("done")
      const rows = await marketplace().listMarketplaceListings({
        channel: "n11",
        product_id: item.product_id ?? "",
      })
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ remote_key: "IMN003", status: "draft", price_override: null })
    })
  },
})
