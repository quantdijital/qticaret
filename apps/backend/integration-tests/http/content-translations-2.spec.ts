import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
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

interface TermView {
  id: string
  name: string
}

interface Entry {
  id: string
  title: string
  category: TermView | null
  author: { id: string; name: string; job_title: string | null; bio?: string | null } | null
}

interface Counted {
  terms: (TermView & { post_count: number })[]
}

interface TranslationView {
  locale: string
  translation: Record<string, unknown>
  translation_status: string | null
  completeness: { required: number; translated: number; missing: string[]; complete: boolean }
}

/** adr/0089 Ek C4 part 2: blog terms and authors, catalog texts and pop-ups per language. */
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

    beforeEach(async () => {
      const container = getContainer()
      admin = await createAdminUser(http, container)
      store = await createStorefront(container)
    })

    it("names a post's category and its author's title in English, or leaves them out", async () => {
      const term = (
        await post<{ term: TermView }>("/admin/content/terms", { kind: "category", name: "Bakım" })
      ).data.term
      const author = (
        await post<{ author: { id: string } }>("/admin/content/authors", {
          name: "Ayşe Demir",
          job_title: "Usta bıçakçı",
          bio: "Yirmi yıldır bıçak yapıyor.",
        })
      ).data.author
      const entry = (
        await post<{ entry: Entry }>("/admin/content", {
          kind: "post",
          title: "Bıçak bakımı",
          status: "published",
          body: doc("Kuru tutun."),
          category_id: term.id,
          author_id: author.id,
        })
      ).data.entry
      await post(`/admin/content/${entry.id}?locale=en`, {
        title: "Knife care",
        body: doc("Keep it dry."),
      })
      const turkish = await storeGet<{ entry: Entry }>(`/store/content/${entry.id}`)
      expect(turkish.data.entry.category?.name).toBe("Bakım")

      // No English rows for the term and author yet: none, never the Turkish
      const bare = await storeGet<{ entry: Entry }>(`/store/content/${entry.id}?locale=en`)
      expect(bare.data.entry.category).toBe(null)
      expect(bare.data.entry.author).toMatchObject({ name: "Ayşe Demir", job_title: null })
      const terms = await storeGet<{ terms: TermView[] }>("/store/content/terms?locale=en")
      expect(terms.data.terms).toEqual([])
      const authorPage = await storeGet<{
        author: { job_title: string | null; bio: string | null }
      }>(`/store/content/authors/${author.id}?locale=en`)
      expect(authorPage.data.author).toMatchObject({ job_title: null, bio: null })

      const savedTerm = await post<TranslationView>(`/admin/content/terms/${term.id}?locale=en`, {
        name: "Care",
      })
      expect(savedTerm.data.completeness).toMatchObject({ complete: true })
      await post(`/admin/content/authors/${author.id}?locale=en`, {
        job_title: "Master cutler",
        bio: "Making knives for twenty years.",
      })
      // A person's name is not translated
      const refused = await post(`/admin/content/authors/${author.id}?locale=en`, { name: "Ayse" })
      expect(refused.status).toBe(400)

      const english = await storeGet<{ entry: Entry }>(`/store/content/${entry.id}?locale=en`)
      expect(english.data.entry.category?.name).toBe("Care")
      expect(english.data.entry.author).toMatchObject({
        name: "Ayşe Demir",
        job_title: "Master cutler",
      })
      const named = await storeGet<{ terms: TermView[] }>("/store/content/terms?locale=en")
      expect(named.data.terms.map((each) => each.name)).toEqual(["Care"])

      // docs/24 C8: an archive and an author page in English count and list only posts open there
      await post("/admin/content", {
        kind: "post",
        title: "Bileme",
        status: "published",
        body: doc("Taşla."),
        category_id: term.id,
        author_id: author.id,
      })
      const trCounts = await storeGet<Counted>("/store/content/terms")
      expect(trCounts.data.terms.map((each) => each.post_count)).toEqual([2])
      const enCounts = await storeGet<Counted>("/store/content/terms?locale=en")
      expect(enCounts.data.terms.map((each) => each.post_count)).toEqual([1])
      const archive = await storeGet<{ entries: { title: string }[]; count: number }>(
        `/store/content?kind=post&category=${(term as TermView & { handle: string }).handle}&locale=en`
      )
      expect(archive.data).toMatchObject({ count: 1, entries: [{ title: "Knife care" }] })
      const enAuthor = await storeGet<{ author: { post_count: number } }>(
        `/store/content/authors/${author.id}?locale=en`
      )
      expect(enAuthor.data.author.post_count).toBe(1)

      const again = await storeGet<{ entry: Entry }>(`/store/content/${entry.id}`)
      expect(JSON.stringify(again.data)).toBe(JSON.stringify(turkish.data))
    })

    it("gives a collection's and a category's text in English, none before", async () => {
      const collection = (
        await post<{ collection: { id: string } }>("/admin/collections", { title: "Kış" })
      ).data.collection
      await post(`/admin/collections/${collection.id}/details`, {
        description_doc: doc("Kışa hazır bıçaklar."),
      })
      const turkish = await storeGet<{ details: { description: string | null } }>(
        `/store/collections/${collection.id}/details`
      )
      expect(turkish.data.details.description).toBe("Kışa hazır bıçaklar.")
      const bare = await storeGet<{ details: { description: string | null } }>(
        `/store/collections/${collection.id}/details?locale=en`
      )
      expect(bare.data.details).toMatchObject({ description: null, description_html: null })

      const saved = await post<TranslationView>(
        `/admin/collections/${collection.id}/details?locale=en`,
        { description_doc: doc("Knives ready for winter.") }
      )
      expect(saved.data.completeness.complete).toBe(true)
      const english = await storeGet<{ details: { description: string | null } }>(
        `/store/collections/${collection.id}/details?locale=en`
      )
      expect(english.data.details.description).toBe("Knives ready for winter.")
      const again = await storeGet(`/store/collections/${collection.id}/details`)
      expect(JSON.stringify(again.data)).toBe(JSON.stringify(turkish.data))
      // Visibility is the Turkish save's
      const refused = await post(`/admin/collections/${collection.id}/details?locale=en`, {
        is_active: false,
      })
      expect(refused.status).toBe(400)

      const category = (
        await post<{ product_category: { id: string } }>("/admin/product-categories", {
          name: "Çakılar",
          is_active: true,
        })
      ).data.product_category
      // No Turkish document yet: a language write has nothing to hang off
      const early = await post(`/admin/category-descriptions/${category.id}?locale=en`, {
        description_doc: doc("Pocket knives."),
      })
      expect(early.status).toBe(400)
      await post(`/admin/category-descriptions/${category.id}`, {
        description_doc: doc("Cep çakıları."),
      })
      const before = await storeGet<{ description_html: string | null }>(
        `/store/category-descriptions/${category.id}?locale=en`
      )
      expect(before.data.description_html).toBe(null)
      await post(`/admin/category-descriptions/${category.id}?locale=en`, {
        description_doc: doc("Pocket knives."),
      })
      const after = await storeGet<{ description_html: string | null }>(
        `/store/category-descriptions/${category.id}?locale=en`
      )
      expect(after.data.description_html).toContain("Pocket knives.")
      const view = await adminGet<TranslationView>(
        `/admin/category-descriptions/${category.id}?locale=en`
      )
      expect(view.data.translation_status).toBe("approved")
    })

    it("shows a pop-up in English only once its texts and button are there", async () => {
      const created = await post<{ popup: { id: string } }>("/admin/popups", {
        name: "Kış duyurusu",
        type: "info",
        title: "Kargo bedava",
        body: "500 TL üzeri siparişlerde kargo bizden.",
        button_label: "Alışverişe başla",
        button_href: "/kategori/kis",
      })
      const { id } = created.data.popup
      await post(`/admin/popups/${id}/status`, { is_active: true })
      const turkish = await storeGet<{ popups: { id: string }[] }>("/store/popups")
      expect(turkish.data.popups.map((each) => each.id)).toEqual([id])
      expect(
        (await storeGet<{ popups: unknown[] }>("/store/popups?locale=en")).data.popups
      ).toEqual([])

      const partial = await post<TranslationView>(`/admin/popups/${id}?locale=en`, {
        title: "Free shipping",
        body: "Over 500 TL, shipping is on us.",
        button_label: "Start shopping",
      })
      expect(partial.data.completeness.missing).toEqual(["button_href"])
      expect(
        (await storeGet<{ popups: unknown[] }>("/store/popups?locale=en")).data.popups
      ).toEqual([])
      await post(`/admin/popups/${id}?locale=en`, { button_href: "/en/category/winter" })
      const english = await storeGet<{ popups: Record<string, unknown>[] }>(
        "/store/popups?locale=en"
      )
      expect(english.data.popups[0]).toMatchObject({
        id,
        title: "Free shipping",
        button: { label: "Start shopping", href: "/en/category/winter" },
      })
      // Where and when it opens stays the Turkish save's
      expect((await post(`/admin/popups/${id}?locale=en`, { priority: 9 })).status).toBe(400)
      const again = await storeGet("/store/popups")
      expect(JSON.stringify(again.data)).toBe(JSON.stringify(turkish.data))
      // The admin list sees the source pop-up only
      const listed = await adminGet<{ popups: { id: string }[] }>("/admin/popups")
      expect(listed.data.popups.map((each) => each.id)).toEqual([id])
    })
  },
})
