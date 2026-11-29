import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"

jest.setTimeout(120 * 1000)

interface Resolution {
  type: string
  path?: string | null
  status?: number
  location?: string
  entity_id?: string
}

interface Slugs {
  slugs: Record<string, { slug: string; path: string; url: string; old_paths: string[] } | null>
  message?: string
}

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

/**
 * docs/24 §3 C3: a record's slug in English, set through the admin API,
 * answers at its English path only; a changed one sends its old English
 * path on with a 301 within English (K11); the Turkish path never moves,
 * and a record without an English slug has no English URL (K10).
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: { headers: Record<string, string> }
    let store: Storefront

    const put = (url: string, body: unknown) =>
      settle(http.put<Slugs>(url, body, { headers: admin.headers }))
    const create = async (title: string) =>
      (
        await settle(
          http.post<{ product: { id: string } }>("/admin/products", product(title), {
            headers: admin.headers,
          })
        )
      ).data.product.id
    const resolve = async (path: string, locale?: string) =>
      (
        await http.get<Resolution>(
          `/store/seo/resolve?path=${encodeURIComponent(path)}${locale ? `&locale=${locale}` : ""}`,
          { headers: store.headers }
        )
      ).data

    // docs/24 K10: a product has an English page only with English turned on and its texts
    // (title, option titles and values) translated; the slug alone opens nothing
    const openInEnglish = async (id: string) => {
      const on = await settle(
        http.post(
          "/admin/platform-settings/seo",
          { storefront_locales: ["en"] },
          { headers: admin.headers }
        )
      )
      expect(on.status).toBe(200)
      const { product: read } = (
        await http.get<{
          product: { options: { id: string; values: { id: string }[] }[] }
        }>(`/admin/products/${id}?fields=options.id,options.values.id`, {
          headers: admin.headers,
        })
      ).data
      const row = (reference: string, referenceId: string, translations: object) => ({
        reference,
        reference_id: referenceId,
        locale_code: "en",
        translations,
      })
      const batch = await settle(
        http.post(
          "/admin/translations/batch",
          {
            create: [
              row("product", id, { title: "Chef's Knife" }),
              ...read.options.flatMap((option) => [
                row("product_option", option.id, { title: "Size" }),
                ...option.values.map((value) =>
                  row("product_option_value", value.id, { value: "Standard" })
                ),
              ]),
            ],
          },
          { headers: admin.headers }
        )
      )
      expect(batch.status).toBe(200)
    }

    beforeEach(async () => {
      admin = await createAdminUser(http, getContainer())
      store = await createStorefront(getContainer())
    })

    it("has no English URL until a slug is set, never the Turkish slug", async () => {
      const id = await create("Şef Bıçağı")

      const read = await http.get<Slugs>(`/admin/seo/product/${id}/slugs`, {
        headers: admin.headers,
      })

      expect(read.data.slugs).toEqual({ en: null })
      expect(await resolve("/urun/sef-bicagi", "en")).toMatchObject({ type: "not_found" })
      expect(await resolve("/urun/sef-bicagi")).toMatchObject({ type: "entity", entity_id: id })
    })

    it("resolves an English slug in English only, and moves a changed one within English", async () => {
      const id = await create("Şef Bıçağı")
      await openInEnglish(id)

      const set = await put(`/admin/seo/product/${id}/slugs/en`, { slug: "chef-knife" })
      expect(set.status).toBe(200)
      expect(set.data.slugs["en"]).toEqual({
        slug: "chef-knife",
        path: "/product/chef-knife",
        url: "/en/product/chef-knife",
        old_paths: [],
      })
      expect(await resolve("/product/chef-knife", "en")).toMatchObject({
        type: "entity",
        entity_id: id,
      })
      // The English path is no Turkish page, and the Turkish one did not move
      expect(await resolve("/product/chef-knife")).toMatchObject({ type: "not_found" })
      expect(await resolve("/urun/sef-bicagi")).toMatchObject({ type: "entity", entity_id: id })

      const changed = await put(`/admin/seo/product/${id}/slugs/en`, { slug: "chefs-knife" })
      expect(changed.data.slugs["en"]).toMatchObject({
        path: "/product/chefs-knife",
        old_paths: ["/product/chef-knife"],
      })
      expect(await resolve("/product/chef-knife", "en")).toEqual({
        type: "redirect",
        path: "/product/chef-knife",
        status: 301,
        location: "/product/chefs-knife",
      })
      expect(await resolve("/product/chefs-knife", "en")).toMatchObject({ type: "entity" })
      expect(await resolve("/urun/sef-bicagi")).toMatchObject({ type: "entity", entity_id: id })
    })

    it("refuses a bad slug, the default language, another record's English path and a kept root", async () => {
      const first = await create("Şef Bıçağı")
      const second = await create("Ekmek Bıçağı")
      await put(`/admin/seo/product/${first}/slugs/en`, { slug: "chef-knife" })

      const cases: [string, unknown, number, string][] = [
        [`/admin/seo/product/${second}/slugs/en`, { slug: "Chef Knife" }, 400, "seo.slug_invalid"],
        [
          `/admin/seo/product/${second}/slugs/tr`,
          { slug: "ekmek" },
          400,
          "seo.locale_slug_unsupported",
        ],
        [
          `/admin/seo/product/${second}/slugs/de`,
          { slug: "brot" },
          400,
          "seo.locale_slug_unsupported",
        ],
        [`/admin/seo/product/${second}/slugs/en`, { slug: "chef-knife" }, 400, "seo.path_taken"],
        [
          `/admin/seo/product/prod_unknown/slugs/en`,
          { slug: "x-knife" },
          404,
          "seo.entity_unknown",
        ],
        [
          `/admin/seo/customer/${second}/slugs/en`,
          { slug: "x-knife" },
          404,
          "seo.entity_type_unknown",
        ],
      ]
      for (const [url, body, status, message] of cases) {
        const answer = await put(url, body)
        expect({ url, status: answer.status, message: answer.data.message }).toEqual({
          url,
          status,
          message,
        })
      }
      // Refusals leave the second record's Turkish page as it was
      expect(await resolve("/urun/ekmek-bicagi")).toMatchObject({ entity_id: second })
    })

    it("takes the English URL away, the Turkish one staying", async () => {
      const id = await create("Şef Bıçağı")
      await put(`/admin/seo/product/${id}/slugs/en`, { slug: "chef-knife" })

      const removed = await settle(
        http.delete<Slugs>(`/admin/seo/product/${id}/slugs/en`, { headers: admin.headers })
      )

      expect(removed.status).toBe(200)
      expect(removed.data.slugs).toEqual({ en: null })
      expect(await resolve("/product/chef-knife", "en")).toMatchObject({ type: "not_found" })
      expect(await resolve("/urun/sef-bicagi")).toMatchObject({ type: "entity", entity_id: id })
      const again = await settle(
        http.delete<Slugs>(`/admin/seo/product/${id}/slugs/en`, { headers: admin.headers })
      )
      expect(again.status).toBe(404)
    })

    it("answers a deleted product's English path as gone, as its Turkish one", async () => {
      const id = await create("Şef Bıçağı")
      await put(`/admin/seo/product/${id}/slugs/en`, { slug: "chef-knife" })

      await http.delete(`/admin/products/${id}`, { headers: admin.headers })

      // The paths are released in a subscriber, after the request answers
      let english = await resolve("/product/chef-knife", "en")
      for (let attempt = 0; attempt < 30 && english.type !== "gone"; attempt++) {
        await new Promise((done) => setTimeout(done, 100))
        english = await resolve("/product/chef-knife", "en")
      }
      expect(english).toMatchObject({ type: "gone" })
      expect(await resolve("/urun/sef-bicagi")).toMatchObject({ type: "gone" })
    })
  },
})
