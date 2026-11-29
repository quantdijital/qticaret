import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

const product = (title: string) => ({
  title,
  status: "published",
  weight: 250,
  length: 30,
  width: 5,
  height: 2,
  options: [{ title: "Boyut", values: ["Standart"] }],
  variants: [
    {
      title: "Standart",
      options: { Boyut: "Standart" },
      manage_inventory: false,
      prices: [{ currency_code: "try", amount: 1000 }],
    },
  ],
})

interface Status {
  id: string
  required: number
  translated: number
  missing: string[]
  has_path: boolean
  complete: boolean
}

interface Summary {
  locale: string
  types: { entity_type: string; total: number; complete: number; incomplete: number }[]
  records: (Status & { entity_type: string; label: string })[]
  count: number
}

/**
 * docs/24 §3 C6: the panel's completeness badge and "Eksik çeviriler"
 * list. A record exists in English once every store of its texts is
 * complete (Medusa's translation, our language rows) and it has an
 * English slug; the list's counts are the badge's measure.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: { headers: Record<string, string> }

    const get = <T>(url: string) =>
      settle(http.get<T & { message?: string }>(url, { headers: admin.headers }))
    const post = <T>(url: string, body: unknown) =>
      settle(http.post<T & { message?: string }>(url, body, { headers: admin.headers }))
    const put = (url: string, body: unknown) =>
      settle(http.put(url, body, { headers: admin.headers }))
    const statusOf = async (type: string, id: string) => {
      const answer = await get<{ statuses: Status[] }>(
        `/admin/translations/status?entity_type=${type}&ids=${id}&locale=en`
      )
      expect(answer.status).toBe(200)
      return answer.data.statuses[0]
    }

    beforeEach(async () => {
      admin = await createAdminUser(http, getContainer())
    })

    it("counts a brand's fields and its slug, complete once all are there", async () => {
      const brand = (
        await post<{ brand: { id: string } }>("/admin/brands", {
          name: "Kuzey Çeliği",
          description_doc: doc("Dövme çelik bıçaklar."),
        })
      ).data.brand
      expect(await statusOf("brand", brand.id)).toEqual({
        id: brand.id,
        required: 3,
        translated: 0,
        missing: ["name", "description_doc", "slug"],
        has_path: false,
        complete: false,
      })

      await post(`/admin/brands/${brand.id}?locale=en`, {
        name: "North Steel",
        description_doc: doc("Forged steel knives."),
      })
      expect(await statusOf("brand", brand.id)).toMatchObject({
        translated: 2,
        missing: ["slug"],
        complete: false,
      })

      expect(
        (await put(`/admin/seo/brand/${brand.id}/slugs/en`, { slug: "north-steel" })).status
      ).toBe(200)
      expect(await statusOf("brand", brand.id)).toMatchObject({
        required: 3,
        translated: 3,
        missing: [],
        has_path: true,
        complete: true,
      })

      // A draft is not published: the page does not exist in English yet (K14)
      await post(`/admin/brands/${brand.id}?locale=en`, { translation_status: "draft" })
      expect((await statusOf("brand", brand.id))?.complete).toBe(false)
    })

    it("reads a product's title from Medusa's translation, and lists what is missing", async () => {
      const created = await post<{ product: { id: string } }>(
        "/admin/products",
        product("Şef Bıçağı")
      )
      const id = created.data.product.id
      expect(await statusOf("product", id)).toMatchObject({
        missing: ["title", "slug"],
        complete: false,
      })

      const before = await get<Summary>("/admin/translations/summary?locale=en&entity_type=product")
      expect(before.status).toBe(200)
      expect(before.data.types.find((type) => type.entity_type === "product")).toEqual({
        entity_type: "product",
        total: 1,
        complete: 0,
        incomplete: 1,
        truncated: false,
      })
      expect(before.data.records).toEqual([
        expect.objectContaining({ entity_type: "product", id, label: "Şef Bıçağı" }),
      ])

      await post("/admin/translations/batch", {
        create: [
          {
            reference: "product",
            reference_id: id,
            locale_code: "en",
            translations: { title: "Chef's Knife" },
          },
        ],
      })
      await put(`/admin/seo/product/${id}/slugs/en`, { slug: "chefs-knife" })
      expect(await statusOf("product", id)).toMatchObject({ missing: [], complete: true })

      const after = await get<Summary>("/admin/translations/summary?locale=en")
      expect(after.data.types.find((type) => type.entity_type === "product")).toMatchObject({
        total: 1,
        complete: 1,
        incomplete: 0,
      })
      expect(after.data.records.map((record) => record.id)).not.toContain(id)
    })

    it("leaves unknown records out and refuses what it cannot measure", async () => {
      const none = await get<{ statuses: Status[] }>(
        "/admin/translations/status?entity_type=brand&ids=brand_none&locale=en"
      )
      expect(none.data.statuses).toEqual([])
      for (const url of [
        "/admin/translations/status?entity_type=menu&ids=x&locale=en",
        "/admin/translations/status?entity_type=brand&ids=x&locale=tr",
        "/admin/translations/status?entity_type=brand&ids=x&locale=de",
        "/admin/translations/status?entity_type=brand&locale=en",
        "/admin/translations/summary?locale=tr",
        // An id is letters, digits and underscores, 64 at most
        "/admin/translations/status?entity_type=brand&ids=brand_1%27%20OR%201%3D1&locale=en",
        `/admin/translations/status?entity_type=brand&ids=${"a".repeat(65)}&locale=en`,
      ]) {
        expect((await get(url)).status).toBe(400)
      }
    })

    it("refuses a Medusa translation whose values are not clean text within their sizes", async () => {
      const id = (await post<{ product: { id: string } }>("/admin/products", product("Bıçak"))).data
        .product.id
      const write = (translations: Record<string, unknown>) =>
        post<{ message?: string }>("/admin/translations/batch", {
          create: [{ reference: "product", reference_id: id, locale_code: "en", translations }],
        })
      for (const translations of [
        { title: "Knife\u0007" },
        { title: "x".repeat(256) },
        { title: 5 },
        { description: "x".repeat(20_001) },
      ]) {
        expect((await write(translations)).status).toBe(400)
      }
      expect((await write({ title: "Knife", description: "Forged.\nSharp." })).status).toBe(200)
    })
  },
})
