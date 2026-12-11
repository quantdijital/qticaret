import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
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
import {
  MARKETPLACES_N11,
  MARKETPLACES_TRENDYOL,
} from "../../src/modules/platform-settings/features"
import { catalogLock } from "../../src/workflows/marketplace/refresh"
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
 * package has `marketplaces.trendyol`. Ids are text (pazaryeri-standardi
 * §4); the refresh runs as a background job (security review O3).
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let fake: FakeTrendyol

    managedForThisFile()

    const pushFlag = async (on: boolean, others: Record<string, boolean> = {}) => {
      const pushed = await settle(
        http.post(
          "/hooks/control-plane/plan",
          signed(
            doc(nextSerial(), {
              limits: { ...NO_LIMITS },
              platform_flags: { [MARKETPLACES_TRENDYOL]: on, ...others },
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

    /** The refresh queued (202), then the overview read until its job ended. */
    const refresh = async (): Promise<Record<string, unknown>> => {
      const queued = await post("/catalog/refresh", {})
      expect(queued.status).toBe(202)
      for (let attempt = 0; attempt < 200; attempt++) {
        const overview = (await get("")).data["overview"] as Record<string, unknown>
        if (overview["refresh_running"] === false) {
          return overview
        }
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      throw new Error("the catalogue refresh did not finish")
    }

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
        await post("/categories/100/attributes", {}),
        await post("/mappings/pcat_x", { remote_category_id: "100" }),
      ]
      expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 404])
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

    it("caches the tree, reads a leaf's attributes once on a write, and keeps mappings", async () => {
      await pushFlag(true)
      await connect()

      expect(await refresh()).toMatchObject({ leaf_categories: 4, catalog_error: null })

      const found = await get("/categories?q=kadın%20elb")
      expect(found.data["categories"]).toEqual([
        { remote_id: "100", name: "Elbise", path: "Giyim > Kadın > Elbise", leaf: true },
      ])

      // Security review O1: the read asks only the cache; the write asks Trendyol, once
      fake.requests.length = 0
      const unread = await get("/categories/100/attributes")
      expect([unread.status, unread.data["attributes"]]).toEqual([200, null])
      expect(fake.requests).toEqual([])
      const [first, together] = await Promise.all([
        post("/categories/100/attributes", {}),
        post("/categories/100/attributes", {}),
      ])
      const again = await get("/categories/100/attributes")
      expect([first.status, together.status]).toEqual([200, 200])
      expect(together.data).toEqual(first.data)
      expect(again.data).toEqual(first.data)
      // The size's values were read on their own, and only the first time
      expect(fake.requests.map((request) => request.path)).toEqual([
        "/integration/product/categories/100/attributes",
        `/integration/product/categories/100/attributes/${String(FAKE_SIZE)}/values`,
      ])

      const dress = await ourCategory("Elbiseler")
      const save = (attribute_map: Record<string, unknown>) =>
        post(`/mappings/${dress}`, { remote_category_id: "100", attribute_map })
      const saved = await save({
        [FAKE_COLOR]: { kind: "attribute", attribute_key: "renk", values: { siyah: "1001" } },
        [FAKE_MATERIAL]: { kind: "fixed", custom_value: "Pamuk" },
      })
      expect(saved.status).toBe(200)
      expect(saved.data["mapping"]).toMatchObject({
        category_id: dress,
        category_name: "Elbiseler",
        remote_category_id: "100",
        state: "incomplete",
        missing: [String(FAKE_SIZE), String(FAKE_ORIGIN)],
      })
      // Review D3: saved again in place, never a second row; a variant option bound by its title
      const resavedMap = {
        [FAKE_MATERIAL]: { kind: "fixed", custom_value: "Keten" },
        [FAKE_SIZE]: { kind: "option", option_title: "Beden", values: { S: "3001" } },
      }
      const resaved = await save(resavedMap)
      expect(resaved.status).toBe(200)
      expect((await get("/mappings")).data["mappings"]).toEqual([
        expect.objectContaining({
          category_id: dress,
          attribute_map: resavedMap,
          missing: [String(FAKE_COLOR), String(FAKE_ORIGIN)],
        }),
      ])
      expect(resaved.data["mapping"]).not.toHaveProperty("brand_remote_id")

      const refused = await Promise.all([
        post(`/mappings/${dress}`, { remote_category_id: "10" }),
        post(`/mappings/${dress}`, { remote_category_id: "999999" }),
        save({ [FAKE_ORIGIN]: { kind: "fixed", custom_value: "Türkiye" } }),
        post("/mappings/pcat_doesnotexist", { remote_category_id: "100" }),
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
      expect(await refresh()).toMatchObject({ catalog_error: null })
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
      await refresh()

      // The tree's own request only: a minute poll (orders, claims) must not take it
      fake.queue({ status: 401, body: {}, path: "/integration/product/product-categories" })
      expect(await refresh()).toMatchObject({ leaf_categories: 4, catalog_error: "auth" })
    })

    it("removes nothing when the tree comes back under half, once (review D1)", async () => {
      await pushFlag(true)
      await connect()
      await refresh()

      // Three of the ten categories: a partial answer, not Giyim closing
      fake.catalog.categories = fake.catalog.categories.slice(1)
      expect(await refresh()).toMatchObject({
        leaf_categories: 4,
        catalog_error: "suspicious_shrink",
      })
      // The same small tree again is the marketplace's real one: applied, the old leaves gone
      const applied = await refresh()
      expect(applied).toMatchObject({ catalog_error: null })
      expect(applied["leaf_categories"]).toBeLessThan(4)
      expect((await get("/categories?q=elbise")).data["categories"]).toEqual([])
    })

    it("gates each channel by its own flag; an unknown channel is 404", async () => {
      const n11 = () =>
        settle(http.get<Answer>("/admin/marketplaces/n11", { headers: owner.headers }))
      // Trendyol sold, n11 not: n11 answers as missing
      await pushFlag(true)
      const unsold = await n11()
      expect([unsold.status, unsold.data.message]).not.toEqual([404, "marketplaces.not_supported"])
      expect(unsold.status).toBe(404)
      // n11 sold: its adapter answers the overview (S1), not connected yet
      await pushFlag(false, { [MARKETPLACES_N11]: true })
      const sold = await n11()
      expect(sold.status).toBe(200)
      // Trendyol now unsold: its routes answer as missing whatever n11's flag says
      expect((await get("")).status).toBe(404)
      const unknown = await settle(
        http.get<Answer>("/admin/marketplaces/amazon", { headers: owner.headers })
      )
      expect(unknown.status).toBe(404)
    })

    it("refuses a refresh while another holds the shop's catalogue (review O3)", async () => {
      await pushFlag(true)
      await connect()
      const locking = getContainer().resolve(Modules.LOCKING)
      await locking.acquire(catalogLock("trendyol"), { expire: 60 })
      const busy = await post("/catalog/refresh", {})
      await locking.release(catalogLock("trendyol"))

      expect([busy.status, busy.data.message]).toEqual([409, "marketplaces.refresh_running"])
      expect((await get("")).data["overview"]).toMatchObject({ refresh_running: false })
    })
  },
})
