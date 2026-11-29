import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { seedDemo } from "../../src/scripts/seed"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

interface SeoResponse {
  locale?: string
  seo: Record<string, string | null>
  translation_status?: string | null
  duplicates?: { seo_title: number; seo_description: number }
}

async function idOf(container: MedusaContainer, entity: string, handle: string) {
  const { data } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity, fields: ["id"], filters: { handle } })
  return (data[0] as { id: string }).id
}

async function seoRows(container: MedusaContainer, filters: Record<string, unknown>) {
  const { data } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity: "seo_meta", fields: ["id", "locale", "source_id", "seo_title"], filters })
  return data as unknown as {
    id: string
    locale: string
    source_id: string | null
    seo_title: string | null
  }[]
}

/** adr/0089: a page's SEO fields per language; the Turkish row never moves for another language. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: { headers: Record<string, string> }
    let kupa: string
    let gomlek: string

    const put = (path: string, body: object) =>
      settle(http.put<SeoResponse>(`/admin/seo/${path}`, body, { headers: admin.headers }))
    const get = (path: string) =>
      settle(http.get<SeoResponse>(`/admin/seo/${path}`, { headers: admin.headers }))

    beforeEach(async () => {
      const container = getContainer()
      admin = await createAdminUser(http, container)
      await seedDemo(container)
      kupa = await idOf(container, "product", "seramik-kupa")
      gomlek = await idOf(container, "product", "keten-gomlek")
    })

    it("writes English as its own row and leaves the Turkish one as it was", async () => {
      const turkish = {
        seo_title: "Seramik Kupa | El Yapımı",
        seo_description: "Fırınlanmış seramikten el yapımı kupa.",
        focus_keyword: "seramik kupa",
        canonical_override: "/urun/seramik-kupa",
        robots_override: "noindex_follow",
      }
      await put(`product/${kupa}`, turkish)
      const before = (await get(`product/${kupa}`)).data.seo

      const english = await put(`product/${kupa}?locale=en`, {
        seo_title: "Ceramic Mug | Handmade",
        seo_description: "A handmade mug of kiln-fired ceramic.",
        og_image_alt: "A white ceramic mug",
      })
      expect(english.status).toBe(200)
      expect(english.data).toMatchObject({
        locale: "en",
        seo: {
          seo_title: "Ceramic Mug | Handmade",
          seo_description: "A handmade mug of kiln-fired ceramic.",
          focus_keyword: null,
          og_image_alt: "A white ceramic mug",
        },
        translation_status: "approved",
      })
      expect(Object.keys(english.data.seo).sort()).toEqual(
        ["focus_keyword", "og_image_alt", "seo_description", "seo_title"].sort()
      )

      // Without a language, and with the default one, the Turkish fields as before
      expect((await get(`product/${kupa}`)).data.seo).toEqual(before)
      expect((await get(`product/${kupa}?locale=tr`)).data.seo).toEqual(before)
      expect(before).toMatchObject(turkish)

      // A second English save changes the English row only
      await put(`product/${kupa}?locale=en`, { seo_title: "Ceramic Mug" })
      expect((await get(`product/${kupa}?locale=en`)).data.seo["seo_title"]).toBe("Ceramic Mug")
      expect((await get(`product/${kupa}`)).data.seo).toEqual(before)

      const rows = await seoRows(getContainer(), { seo_title: ["Ceramic Mug", turkish.seo_title] })
      const source = rows.find((row) => row.locale === "tr")
      expect(rows.find((row) => row.locale === "en")?.source_id).toBe(source?.id)
    })

    it("answers an untranslated language with empty fields, never the Turkish ones", async () => {
      await put(`product/${kupa}`, { seo_title: "Seramik Kupa" })
      const answer = await get(`product/${kupa}?locale=en`)

      expect(answer.status).toBe(200)
      expect(answer.data).toMatchObject({
        locale: "en",
        seo: { seo_title: null, seo_description: null },
        translation_status: null,
      })
    })

    it("hangs English off an empty Turkish row when the page has none", async () => {
      await put(`product/${gomlek}?locale=en`, { seo_title: "Linen Shirt" })

      expect((await get(`product/${gomlek}`)).data.seo).toMatchObject({
        seo_title: null,
        seo_description: null,
        canonical_override: null,
      })
      expect((await get(`product/${gomlek}?locale=en`)).data.seo["seo_title"]).toBe("Linen Shirt")

      // Both go with the product
      await http.delete(`/admin/products/${gomlek}`, { headers: admin.headers })
      expect(await seoRows(getContainer(), { seo_title: "Linen Shirt" })).toHaveLength(0)
    })

    it("counts duplicate titles within a language only", async () => {
      await put(`product/${kupa}`, { seo_title: "Weekend Sale" })
      const english = await put(`product/${gomlek}?locale=en`, { seo_title: "Weekend Sale" })
      expect(english.data.duplicates).toEqual({ seo_title: 0, seo_description: 0 })

      const second = await put(`product/${kupa}?locale=en`, { seo_title: "weekend  sale" })
      expect(second.data.duplicates).toEqual({ seo_title: 1, seo_description: 0 })
    })

    it("refuses the source's own fields in another language, and unknown languages", async () => {
      const canonical = await put(`product/${kupa}?locale=en`, { canonical_override: "/en/mug" })
      const robots = await put(`product/${kupa}?locale=en`, { robots_override: "noindex_follow" })
      const unknown = await put(`product/${kupa}?locale=de`, { seo_title: "Becher" })
      const region = await get(`product/${kupa}?locale=en-US`)

      expect([canonical.status, robots.status, unknown.status, region.status]).toEqual([
        400, 400, 400, 400,
      ])
      expect(JSON.stringify(canonical.data)).toContain("translation.field_not_translatable")
      expect(JSON.stringify(unknown.data)).toContain("translation.locale_invalid")
      expect((await get(`product/${kupa}`)).data.seo["canonical_override"]).toBeNull()
    })
  },
})
