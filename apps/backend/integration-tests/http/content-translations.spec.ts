import type { MedusaContainer } from "@medusajs/framework/types"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { CONTENT_MODULE } from "../../src/modules/content"
import type ContentModuleService from "../../src/modules/content/service"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"

jest.setTimeout(180 * 1000)

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

interface Entry {
  id: string
  title: string
  excerpt: string | null
  html?: string
  category?: unknown
}

interface Brand {
  id: string
  name: string
  description: string | null
  description_html?: string | null
}

interface TranslationView {
  locale: string
  translation: Record<string, unknown>
  translation_status: string | null
  completeness: { required: number; translated: number; missing: string[]; complete: boolean }
}

/** Every row of an entry, its language rows included (they hang off it by `source_id`). */
async function entryRows(container: MedusaContainer, id: string) {
  const service = container.resolve<ContentModuleService>(CONTENT_MODULE)
  const [source] = await service.listContentEntries({ id }, { take: 1 })
  const rows = await service.listContentEntries({ source_id: id }, { take: null })
  return { source, rows }
}

/** adr/0089, docs/24 C4: our content per language; Turkish answers never move. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: { headers: Record<string, string> }
    let store: Storefront

    const post = <T>(url: string, body: unknown) =>
      settle(http.post<T & { message?: string }>(url, body, { headers: admin.headers }))
    const adminGet = <T>(url: string) => settle(http.get<T>(url, { headers: admin.headers }))
    const storeGet = <T>(url: string) =>
      settle(http.get<T & { message?: string }>(url, { headers: store.headers }))

    const createPost = async () =>
      (
        await post<{ entry: Entry }>("/admin/content", {
          kind: "post",
          title: "Bıçak bakımı",
          status: "published",
          excerpt: "Kısa özet",
          body: doc("Bıçağınızı kuru tutun."),
        })
      ).data.entry

    beforeEach(async () => {
      const container = getContainer()
      admin = await createAdminUser(http, container)
      store = await createStorefront(container)
    })

    it("serves a post's English row under ?locale=en and Turkish unchanged without it", async () => {
      const entry = await createPost()
      const turkish = await storeGet<{ entry: Entry }>(`/store/content/${entry.id}`)
      expect(turkish.status).toBe(200)

      // No English yet: the post is not there in English, not Turkish under English (K22)
      expect((await storeGet(`/store/content/${entry.id}?locale=en`)).status).toBe(404)
      const emptyList = await storeGet<{ entries: Entry[]; count: number }>(
        "/store/content?kind=post&locale=en"
      )
      expect(emptyList.data.entries.map((each) => each.id)).not.toContain(entry.id)

      const saved = await post<TranslationView>(`/admin/content/${entry.id}?locale=en`, {
        title: "Knife care",
        body: doc("Keep your knife dry."),
      })
      expect(saved.status).toBe(200)
      expect(saved.data).toMatchObject({
        locale: "en",
        translation_status: "approved",
        translation: { title: "Knife care", excerpt: null },
        completeness: { complete: true, missing: [] },
      })

      const english = await storeGet<{ entry: Entry }>(`/store/content/${entry.id}?locale=en`)
      expect(english.status).toBe(200)
      expect(english.data.entry.title).toBe("Knife care")
      expect(english.data.entry.html).toContain("Keep your knife dry.")
      // Its own summary is not translated: the English opening, never the Turkish excerpt
      expect(english.data.entry.excerpt).toBe("Keep your knife dry.")
      const list = await storeGet<{ entries: Entry[] }>("/store/content?kind=post&locale=en")
      expect(list.data.entries.map((each) => each.title)).toEqual(["Knife care"])

      // Without a locale the answer is byte for byte what it was
      const again = await storeGet<{ entry: Entry }>(`/store/content/${entry.id}`)
      expect(JSON.stringify(again.data)).toBe(JSON.stringify(turkish.data))
      expect((await storeGet(`/store/content/${entry.id}?locale=xx`)).status).toBe(400)
    })

    it("keeps Turkish and English writes apart, and refuses structure in a language", async () => {
      const container = getContainer()
      const entry = await createPost()
      await post(`/admin/content/${entry.id}?locale=en`, {
        title: "Knife care",
        body: doc("Keep it dry."),
      })
      const before = await entryRows(container, entry.id)

      await post(`/admin/content/${entry.id}`, { title: "Bıçak bakımı rehberi" })
      const afterTurkish = await entryRows(container, entry.id)
      expect(afterTurkish.rows).toEqual(before.rows)
      expect(afterTurkish.source?.title).toBe("Bıçak bakımı rehberi")

      await post(`/admin/content/${entry.id}?locale=en`, { title: "Knife care guide" })
      const afterEnglish = await entryRows(container, entry.id)
      expect(afterEnglish.source).toEqual(afterTurkish.source)
      expect(afterEnglish.rows.map((row) => row.title)).toEqual(["Knife care guide"])

      const refused = await post(`/admin/content/${entry.id}?locale=en`, { handle: "knife" })
      expect(refused.status).toBe(400)
      // The API answers an i18n key (`HttpErrorResponse`); the panel turns it into a sentence
      expect(refused.data.message).toBe("translation.field_not_translatable")
      const view = await adminGet<TranslationView>(`/admin/content/${entry.id}?locale=en`)
      expect(view.data.translation["title"]).toBe("Knife care guide")
    })

    it("a draft or pending translation is not served; deleting the post takes its rows", async () => {
      const container = getContainer()
      const entry = await createPost()
      await post(`/admin/content/${entry.id}?locale=en`, {
        title: "Knife care",
        body: doc("Keep it dry."),
        translation_status: "pending_review",
      })
      expect((await storeGet(`/store/content/${entry.id}?locale=en`)).status).toBe(404)
      const view = await adminGet<TranslationView>(`/admin/content/${entry.id}?locale=en`)
      expect(view.data.completeness.complete).toBe(false)

      await settle(http.delete(`/admin/content/${entry.id}`, { headers: admin.headers }))
      const service = container.resolve<ContentModuleService>(CONTENT_MODULE)
      expect(await service.listContentEntries({ source_id: entry.id }, { take: null })).toEqual([])
    })

    it("serves a brand's English name and description, or not at all", async () => {
      const created = await post<{ brand: Brand }>("/admin/brands", {
        name: "Kuzey Çeliği",
        description_doc: doc("Dövme çelik bıçaklar."),
      })
      const brand = created.data.brand
      const turkish = await storeGet<{ brand: Brand }>(`/store/brands/${brand.id}`)
      expect((await storeGet(`/store/brands/${brand.id}?locale=en`)).status).toBe(404)

      // The name alone is not enough: the Turkish has a description document
      const partial = await post<TranslationView>(`/admin/brands/${brand.id}?locale=en`, {
        name: "Northern Steel",
      })
      expect(partial.data.completeness).toMatchObject({
        complete: false,
        missing: ["description_doc"],
      })
      expect((await storeGet(`/store/brands/${brand.id}?locale=en`)).status).toBe(404)

      await post(`/admin/brands/${brand.id}?locale=en`, {
        description_doc: doc("Forged steel knives."),
      })
      const english = await storeGet<{ brand: Brand }>(`/store/brands/${brand.id}?locale=en`)
      expect(english.status).toBe(200)
      expect(english.data.brand.name).toBe("Northern Steel")
      expect(english.data.brand.description).toBe("Forged steel knives.")
      expect(english.data.brand.description_html).toContain("Forged steel knives.")
      const list = await storeGet<{ brands: Brand[] }>("/store/brands?locale=en")
      expect(list.data.brands.map((each) => each.name)).toEqual(["Northern Steel"])

      const again = await storeGet<{ brand: Brand }>(`/store/brands/${brand.id}`)
      expect(JSON.stringify(again.data)).toBe(JSON.stringify(turkish.data))
      const turkishList = await storeGet<{ brands: Brand[] }>("/store/brands")
      expect(turkishList.data.brands.map((each) => each.name)).toEqual(["Kuzey Çeliği"])
    })
  },
})
