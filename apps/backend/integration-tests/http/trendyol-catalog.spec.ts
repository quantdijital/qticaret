import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  FAKE_COLOR,
  FAKE_MATERIAL,
  FAKE_ORIGIN,
  FAKE_SIZE,
  fakeTrendyolCatalog,
  startFakeTrendyol,
} from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"

jest.setTimeout(120 * 1000)

const ROOT = "/admin/marketplaces/trendyol"

interface Answer {
  message?: string
  [key: string]: unknown
}

/**
 * adr/0092 P2: the Trendyol category tree and attributes cached from the
 * fake Trendyol, and our categories mapped to its leaves, only while the
 * package has `marketplaces.trendyol`.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let fake: FakeTrendyol

    managedForThisFile()

    const pushFlag = async (on: boolean) => {
      const pushed = await settle(
        http.post(
          "/hooks/control-plane/plan",
          signed(
            doc(nextSerial(), {
              limits: { ...NO_LIMITS },
              platform_flags: { [MARKETPLACES_TRENDYOL]: on },
            })
          )
        )
      )
      expect(pushed.status).toBe(200)
    }
    const get = (path: string) =>
      settle(http.get<Answer>(`${ROOT}${path}`, { headers: owner.headers }))
    const post = (path: string, body: unknown) =>
      settle(http.post<Answer>(`${ROOT}${path}`, body, { headers: owner.headers }))
    const remove = (path: string) =>
      settle(http.delete<Answer>(`${ROOT}${path}`, { headers: owner.headers }))

    const connect = async () => {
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
    }
    const ourCategory = async (name: string): Promise<string> => {
      const made = await settle(
        http.post<{ product_category: { id: string } }>(
          "/admin/product-categories",
          { name, is_active: true },
          { headers: owner.headers }
        )
      )
      expect(made.status).toBe(200)
      return made.data.product_category.id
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
      // A test may change the fake's tree; each starts from the whole one
      Object.assign(fake.catalog, fakeTrendyolCatalog())
    })

    it("answers as missing while the package has no Trendyol; asks nobody", async () => {
      await pushFlag(false)
      fake.requests.length = 0
      const answers = [
        await get(""),
        await get("/categories"),
        await post("/catalog/refresh", {}),
        await post("/mappings/pcat_x", { remote_category_id: 100 }),
      ]
      expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404])
      expect(fake.requests).toEqual([])
    })

    it("refuses refreshing before an account is connected", async () => {
      await pushFlag(true)
      const refreshed = await post("/catalog/refresh", {})
      expect([refreshed.status, refreshed.data.message]).toEqual([
        400,
        "marketplaces.trendyol_not_connected",
      ])
    })

    it("caches the tree, reads a leaf's attributes once, and keeps mappings", async () => {
      await pushFlag(true)
      await connect()

      const refreshed = await post("/catalog/refresh", {})
      expect(refreshed.status).toBe(200)
      expect(refreshed.data["trendyol"]).toMatchObject({ leaf_categories: 4, catalog_error: null })

      const found = await get("/categories?q=kadın%20elb")
      expect(found.data["categories"]).toEqual([
        { remote_id: 100, name: "Elbise", path: "Giyim > Kadın > Elbise", leaf: true },
      ])

      fake.requests.length = 0
      const first = await get("/categories/100/attributes")
      const again = await get("/categories/100/attributes")
      expect(first.status).toBe(200)
      expect(again.data).toEqual(first.data)
      // The size's values were read on their own, and only the first time
      expect(fake.requests.map((request) => request.path)).toEqual([
        "/integration/product/categories/100/attributes",
        `/integration/product/categories/100/attributes/${String(FAKE_SIZE)}/values`,
      ])

      const dress = await ourCategory("Elbiseler")
      const saved = await post(`/mappings/${dress}`, {
        remote_category_id: 100,
        attribute_map: {
          [FAKE_COLOR]: { kind: "attribute", attribute_key: "renk", values: { siyah: 1001 } },
          [FAKE_MATERIAL]: { kind: "fixed", custom_value: "Pamuk" },
        },
      })
      expect(saved.status).toBe(200)
      expect(saved.data["mapping"]).toMatchObject({
        category_id: dress,
        category_name: "Elbiseler",
        state: "incomplete",
        missing: [FAKE_SIZE, FAKE_ORIGIN],
      })

      const refused = await Promise.all([
        post(`/mappings/${dress}`, { remote_category_id: 10 }),
        post(`/mappings/${dress}`, { remote_category_id: 999_999 }),
        post(`/mappings/${dress}`, {
          remote_category_id: 100,
          attribute_map: { [FAKE_ORIGIN]: { kind: "fixed", custom_value: "Türkiye" } },
        }),
        post("/mappings/pcat_doesnotexist", { remote_category_id: 100 }),
      ])
      expect(refused.map((answer) => [answer.status, answer.data.message])).toEqual([
        [400, "marketplaces.category_not_leaf"],
        [400, "marketplaces.category_unknown"],
        [400, "marketplaces.binding_custom_not_allowed"],
        [404, "marketplaces.our_category_unknown"],
      ])

      // Trendyol drops the category: the cache follows, the mapping stays and says so
      const women = fake.catalog.categories[0]?.subCategories[0]
      women?.subCategories.shift()
      expect(women?.name).toBe("Kadın")
      expect((await post("/catalog/refresh", {})).status).toBe(200)
      const listed = await get("/mappings")
      expect(listed.data["mappings"]).toEqual([
        expect.objectContaining({ category_id: dress, state: "category_gone" }),
      ])

      const removed = await remove(`/mappings/${dress}`)
      expect(removed.data).toEqual({ id: dress, deleted: true })
      expect((await get("/mappings")).data["mappings"]).toEqual([])
    })

    it("keeps the cache and records why when Trendyol refuses the refresh", async () => {
      await pushFlag(true)
      await connect()
      expect((await post("/catalog/refresh", {})).status).toBe(200)

      fake.queue({ status: 401, body: {} })
      const failed = await post("/catalog/refresh", {})
      expect(failed.status).toBeGreaterThanOrEqual(400)
      const overview = await get("")
      expect(overview.data["trendyol"]).toMatchObject({ leaf_categories: 4, catalog_error: "auth" })
    })
  },
})
