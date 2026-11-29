import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"

jest.setTimeout(120 * 1000)

interface StoreLink {
  label: string | null
  kind: string
  target: string | null
  path: string | null
  children: StoreLink[]
}

interface StoreMenus {
  menus: { title: string; location: string; rank: number; items: StoreLink[] }[]
}

interface TextLink {
  key: string
  kind: string
  source_label: string | null
  needs_label: boolean
  needs_url: boolean
  label: string | null
  no_path: boolean
  children: TextLink[]
}

interface AdminTexts {
  locale: string
  texts: {
    id: string
    title: string
    location: string
    needs_title: boolean
    missing: number
    translation: { title: string | null; translation_status: string } | null
    links: TextLink[]
  }[]
  message?: string
}

/** adr/0089 Ek C5: a menu's words in another language; nothing falls back to Turkish (K22). */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient

    it("shows a link in English only with its English words and path, Turkish unchanged", async () => {
      const container = getContainer()
      const owner = await createAdminUser(http, container)
      const store = await createStorefront(container)
      const asOwner = { headers: owner.headers }
      const post = <T>(url: string, body: unknown) =>
        settle(http.post<T & { message?: string }>(url, body, asOwner))
      const category = async (name: string) =>
        (
          await post<{ product_category: { id: string } }>("/admin/product-categories", {
            name,
            is_active: true,
          })
        ).data.product_category.id
      const knives = await category("Çakılar")
      const forks = await category("Çatallar")
      // Only the knives have an English address
      expect(
        (
          await settle(
            http.put(`/admin/seo/category/${knives}/slugs/en`, { slug: "knives" }, asOwner)
          )
        ).status
      ).toBe(200)

      const mainItems = [
        { link: { kind: "category", target: knives, label: null } },
        { link: { kind: "category", target: forks, label: null } },
        { link: { kind: "system", target: "blog", label: null } },
        { link: { kind: "system", target: "shop", label: "Mağaza" } },
        { link: { kind: "url", url: "/kampanya", label: "Kampanya" } },
      ]
      const main = await post<{ menu: { id: string } }>("/admin/storefront-menus", {
        title: "Ana menü",
        location: "main",
        items: mainItems,
      })
      const footer = await post<{ menu: { id: string } }>("/admin/storefront-menus", {
        title: "Kurumsal",
        location: "footer",
        items: [{ link: { kind: "system", target: "home", label: null } }],
      })
      expect(main.status).toBe(201)
      expect(footer.status).toBe(201)
      const mainId = main.data.menu.id
      const footerId = footer.data.menu.id
      const storeGet = (query = "") =>
        settle(http.get<StoreMenus>(`/store/storefront-menus${query}`, { headers: store.headers }))
      const turkishBefore = await storeGet()

      // No words yet: only the storefront's own page named by the storefront; no footer column
      const bare = await storeGet("?locale=en")
      expect(bare.data.menus).toEqual([
        {
          title: "",
          location: "main",
          rank: 0,
          items: [{ label: null, kind: "system", target: "blog", path: null, children: [] }],
        },
      ])

      const source = await post(`/admin/storefront-menus/${mainId}/texts?locale=tr`, { links: {} })
      const unsafe = await post(`/admin/storefront-menus/${mainId}/texts?locale=en`, {
        links: { "url:/kampanya": { label: "Sale", url: "javascript:alert(1)" } },
      })
      const saved = await post<AdminTexts>(`/admin/storefront-menus/${mainId}/texts?locale=en`, {
        links: {
          [`category:${knives}`]: { label: "Knives" },
          [`category:${forks}`]: { label: "Forks" },
          "url:/kampanya": { label: "Sale", url: "/en/sale" },
          "brand:gone": { label: "Dropped" },
        },
      })
      await post(`/admin/storefront-menus/${footerId}/texts?locale=en`, { title: "Company" })
      expect(source.status).toBe(400)
      expect(source.data.message).toBe("translation.locale_is_source")
      expect(unsafe.status).toBe(400)
      expect(saved.status).toBe(200)

      const english = await storeGet("?locale=en")
      const shownMain = english.data.menus.find((menu) => menu.location === "main")
      expect(shownMain?.items.map((link) => [link.kind, link.label, link.path])).toEqual([
        ["category", "Knives", expect.stringMatching(/^\/en\/(.+\/)?knives$/)],
        ["system", null, null],
        ["url", "Sale", "/en/sale"],
      ])
      expect(english.data.menus.find((menu) => menu.location === "footer")).toMatchObject({
        title: "Company",
        items: [{ kind: "system", target: "home", label: null }],
      })
      const words = JSON.stringify(english.data)
      for (const turkish of ["Çakılar", "Çatallar", "Mağaza", "Kampanya", "Kurumsal", "Ana menü"]) {
        expect(words).not.toContain(turkish)
      }
      // The Turkish answer is the same as before the English words
      expect((await storeGet()).data).toEqual(turkishBefore.data)

      // The panel's language mode: Turkish beside English, what is missing, no English path
      const admin = await settle(http.get<AdminTexts>("/admin/storefront-menus?locale=en", asOwner))
      const mainTexts = admin.data.texts.find((menu) => menu.id === mainId)
      expect(mainTexts?.missing).toBe(1)
      expect(
        mainTexts?.links.map((link) => [
          link.source_label,
          link.label,
          link.needs_label,
          link.no_path,
        ])
      ).toEqual([
        ["Çakılar", "Knives", true, false],
        ["Çatallar", "Forks", true, true],
        [null, null, false, false],
        ["Mağaza", null, true, false],
        ["Kampanya", "Sale", true, false],
      ])
      expect(JSON.stringify(mainTexts)).not.toContain("Dropped")

      // The menu saved again in Turkish, its links in another order: the words stay with them
      await post(`/admin/storefront-menus/${mainId}`, {
        title: "Ana menü",
        location: "main",
        items: [...mainItems].reverse(),
      })
      const reordered = await storeGet("?locale=en")
      expect(reordered.data.menus[0]?.items.map((link) => link.label)).toEqual([
        "Sale",
        null,
        "Knives",
      ])
    })
  },
})
