import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { FAKE_COLOR, FAKE_ORIGIN, FAKE_SIZE, startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { runListingSync } from "../../src/workflows/marketplace/listings-sync"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"

jest.setTimeout(180 * 1000)

const ROOT = "/admin/marketplaces/trendyol"

interface Answer {
  message?: string
  [key: string]: unknown
}

/**
 * T-P3: our products listed on the fake Trendyol. Pre-send checks become
 * issues before any call; a barcode Trendyol already lists is matched;
 * the rest go in a batch, its result is read, approval and rejection come
 * in by reconcile (with Trendyol's reasons verbatim and a grouped bell),
 * a listing gone there is `delisted`; "tekrar dene" sends again.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let fake: FakeTrendyol
    let serial = 0

    managedForThisFile()

    const marketplace = () => getContainer().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const get = (path: string) =>
      settle(http.get<Answer>(`${ROOT}${path}`, { headers: owner.headers }))
    const post = (path: string, body: unknown) =>
      settle(http.post<Answer>(`${ROOT}${path}`, body, { headers: owner.headers }))
    const bells = async (trigger: string) =>
      getContainer()
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ trigger_type: `marketplaces.${trigger}` })

    const settled = async (id: string) => {
      for (let attempt = 0; attempt < 200; attempt++) {
        const { data } = await http.get<{ async_job: { status: string; result: unknown } }>(
          `/admin/async-jobs/${id}`,
          { headers: owner.headers }
        )
        if (data.async_job.status !== "queued" && data.async_job.status !== "running") {
          return data.async_job
        }
        await new Promise((resolve) => setTimeout(resolve, 150))
      }
      throw new Error("job did not finish")
    }

    const setUp = async () => {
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
      const queued = await post("/catalog/refresh", {})
      expect(queued.status).toBe(202)
      for (let attempt = 0; attempt < 200; attempt++) {
        const overview = (await get("")).data["overview"] as Record<string, unknown>
        if (overview["refresh_running"] === false) break
        await new Promise((resolve) => setTimeout(resolve, 150))
      }
      expect((await post("/categories/100/attributes", {})).status).toBe(200)
    }

    /** A category mapped to Trendyol's 100, a brand mapped to 101, a product in both. */
    const catalogue = async (barcodes: (string | null)[]) => {
      serial++
      const category = await settle(
        http.post<{ product_category: { id: string } }>(
          "/admin/product-categories",
          { name: `Bıçak ${String(serial)}`, is_active: true },
          { headers: owner.headers }
        )
      )
      const categoryId = category.data.product_category.id
      const mapped = await post(`/mappings/${categoryId}`, {
        remote_category_id: "100",
        attribute_map: {
          [String(FAKE_COLOR)]: { kind: "option", option_title: "Renk", values: { Siyah: "1001" } },
          [String(FAKE_SIZE)]: { kind: "option", option_title: "Beden", values: { S: "3001" } },
          [String(FAKE_ORIGIN)]: { kind: "field", field: "origin_country", values: { TR: "2001" } },
        },
      })
      expect(mapped.status).toBe(200)
      const brand = await settle(
        http.post<{ brand: { id: string } }>(
          "/admin/brands",
          { name: `Örnek ${String(serial)}`, handle: `ornek-tp3-${String(serial)}` },
          { headers: owner.headers }
        )
      )
      expect(brand.status).toBe(201)
      const brandId = brand.data.brand.id
      expect(
        (await post(`/brands/${brandId}`, { remote_id: "101", remote_name: "Örnek Marka" })).status
      ).toBe(200)
      const { result } = await createProductsWorkflow(getContainer()).run({
        input: {
          products: [
            {
              title: "Çelik şef bıçağı",
              handle: `celik-bicak-${String(serial)}`,
              status: "published",
              origin_country: "TR",
              images: [{ url: "https://cdn.example.com/bicak.jpg" }],
              category_ids: [categoryId],
              options: [
                { title: "Renk", values: ["Siyah"] },
                { title: "Beden", values: ["S"] },
              ],
              variants: barcodes.map((barcode, index) => ({
                title: `V${String(index)}`,
                sku: `TP3-${String(serial)}-${String(index)}`,
                ...(barcode ? { barcode } : {}),
                options: { Renk: "Siyah", Beden: "S" },
                manage_inventory: true,
                prices: [{ currency_code: "try", amount: 120.5 }],
              })),
            },
          ],
        },
      })
      const product = result[0]
      if (!product) throw new Error("no product")
      expect(
        (
          await settle(
            http.post(
              `/admin/products/${product.id}/brand`,
              { brand_id: brandId },
              { headers: owner.headers }
            )
          )
        ).status
      ).toBe(200)
      return { productId: product.id, variants: product.variants.map((v) => v.id) }
    }

    const rows = (productId: string) =>
      marketplace().listMarketplaceListings(
        { product_id: productId },
        { order: { variant_id: "ASC" } }
      )

    const send = async (productId: string, force = false) => {
      const queued = await post("/listings", { product_ids: [productId], force })
      expect(queued.status).toBe(202)
      return settled(queued.data["job_id"] as string)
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
      owner = await createAdminUser(http, getContainer())
      await setUp()
    })

    it("stops what fails the pre-send check, before any call, as an issue", async () => {
      expect(
        (await post("/listing-settings", { vat_rate: 20, cargo_company_id: "10" })).status
      ).toBe(200)
      const { productId } = await catalogue([null])
      const sentBefore = fake.listings.sent.length
      const job = await send(productId)
      expect(job.status).toBe("succeeded")
      expect(fake.listings.sent.length).toBe(sentBefore)
      const [row] = await rows(productId)
      expect(row?.status).toBe("draft")
      const issues = (await get("/issues")).data["issues"] as {
        code: string
        trigger_type: string
      }[]
      expect(issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "barcode_missing", trigger_type: "listing_invalid" }),
        ])
      )
    })

    it("sends a batch, waits for approval, and tells a rejection with Trendyol's words", async () => {
      expect(
        (await post("/listing-settings", { vat_rate: 20, cargo_company_id: "10" })).status
      ).toBe(200)
      const a = `869${String(Date.now()).slice(-9)}1`
      const b = `869${String(Date.now()).slice(-9)}2`
      const { productId, variants } = await catalogue([a, b])
      fake.listings.holdBatches = true
      expect((await send(productId)).status).toBe("succeeded")
      const sent = fake.listings.sent.at(-1)
      expect(sent?.method).toBe("POST")
      expect(sent?.items[0]).toMatchObject({
        brandId: 101,
        categoryId: 100,
        quantity: 0,
        salePrice: 120.5,
      })
      expect((await rows(productId)).map((row) => row.status)).toEqual([
        "pending_batch",
        "pending_batch",
      ])

      // Still in progress: nothing moves; then done
      await runListingSync(getContainer(), "batches")
      expect((await rows(productId)).map((row) => row.status)).toEqual([
        "pending_batch",
        "pending_batch",
      ])
      fake.listings.finishBatches()
      fake.listings.holdBatches = false
      await runListingSync(getContainer(), "batches")
      expect((await rows(productId)).map((row) => row.status)).toEqual([
        "pending_approval",
        "pending_approval",
      ])

      const before = (await bells("listing_rejected")).length
      fake.listings.approve(a)
      fake.listings.reject(b, ["Ürün görseli kurallara uygun değil."])
      await runListingSync(getContainer(), "pending")
      const after = await rows(productId)
      const byVariant = new Map(after.map((row) => [row.variant_id, row.status]))
      expect([byVariant.get(variants[0] ?? ""), byVariant.get(variants[1] ?? "")].sort()).toEqual([
        "active",
        "rejected",
      ])
      expect((await bells("listing_rejected")).length).toBe(before + 1)
      const issues = (await get("/issues")).data["issues"] as {
        code: string
        text: string
        id: string
      }[]
      const rejected = issues.find((issue) => issue.code === "rejected")
      expect(rejected?.text).toBe("Ürün görseli kurallara uygun değil.")

      // The badge of the product list
      const states = await get(`/listings/states?product_ids=${productId}`)
      expect(states.data["states"]).toEqual([
        expect.objectContaining({ product_id: productId, statuses: { active: 1, rejected: 1 } }),
      ])

      // "Tekrar dene": the rejected variant sent again, as an update
      const retried = await post("/issues/retry", { ids: [rejected?.id] })
      expect(retried.status).toBe(202)
      expect((await settled(retried.data["job_id"] as string)).status).toBe("succeeded")
      expect(fake.listings.sent.at(-1)).toMatchObject({
        method: "PUT",
        items: [expect.objectContaining({ barcode: b })],
      })

      // Gone on Trendyol: the nightly read says delisted
      fake.listings.delist(a)
      const delisted = (await bells("listing_delisted")).length
      await runListingSync(getContainer(), "all")
      expect((await rows(productId)).find((row) => row.remote_key === a)?.status).toBe("delisted")
      expect((await bells("listing_delisted")).length).toBe(delisted + 1)
    })

    it("matches a barcode Trendyol already lists instead of creating it again", async () => {
      expect(
        (await post("/listing-settings", { vat_rate: 10, cargo_company_id: "10" })).status
      ).toBe(200)
      const code = `868${String(Date.now()).slice(-9)}7`
      fake.listings.autoApprove = true
      // Listed on Trendyol before the shop connected us
      fake.listings.products.set(code, {
        id: 1,
        barcode: code,
        productMainId: "eski",
        title: "Eski başlık",
        approved: true,
        rejected: false,
        archived: false,
        onSale: true,
        quantity: 3,
        salePrice: 99,
        reasons: [],
      })
      const { productId } = await catalogue([code])
      const sentBefore = fake.listings.sent.length
      expect((await send(productId)).status).toBe("succeeded")
      expect(fake.listings.sent.length).toBe(sentBefore)
      const [row] = await rows(productId)
      expect([row?.status, row?.remote_key]).toEqual(["active", code])

      const page = await get("/products?listed=true&limit=50")
      expect(page.status).toBe(200)
      expect((page.data["products"] as { id: string }[]).map((product) => product.id)).toContain(
        productId
      )

      const brands = await get("/remote-brands?q=örnek")
      expect(brands.data["brands"]).toEqual([{ id: "101", name: "Örnek Marka" }])

      const override = await post(`/products/${productId}/category`, { remote_category_id: "999" })
      expect([override.status, override.data.message]).toEqual([
        400,
        "marketplaces.category_unknown",
      ])
    })

    it("refuses a channel the owner paused (409) and writes nothing", async () => {
      const { productId } = await catalogue([`867${String(Date.now()).slice(-9)}3`])
      const [channel] = await marketplace().listMarketplaceChannels({ channel: "trendyol" })
      await marketplace().updateMarketplaceChannels({ id: channel?.id ?? "", state: "paused" })
      const queued = await post("/listings", { product_ids: [productId] })
      expect([queued.status, queued.data.message]).toEqual([409, "marketplaces.paused"])
      await marketplace().updateMarketplaceChannels({ id: channel?.id ?? "", state: "active" })
    })
  },
})
