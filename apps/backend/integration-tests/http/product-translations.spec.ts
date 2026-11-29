import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { stockShop, stockedProduct } from "../helpers/stock"
import { createStorefront } from "../helpers/storefront"

jest.setTimeout(180 * 1000)

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

interface Addon {
  id: string
  label: string | null
  price?: number
  choices?: { id: string; label: string | null; price: number }[]
}

interface Facts {
  facts: Record<string, { badge?: { kind: string; text?: string } }>
}

/**
 * adr/0089 Ek C4 part 2: a product's add-on texts, brand and badge in
 * English; prices and structure never come from a translation.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient

    it("serves add-on texts in English, prices the source's, Turkish unchanged", async () => {
      const container = getContainer()
      const shop = await stockShop(container)
      const store = await createStorefront(container)
      const admin = await createAdminUser(http, container)
      const post = <T>(url: string, body: unknown) =>
        settle(http.post<T & { message?: string }>(url, body, { headers: admin.headers }))
      const storeGet = <T>(url: string) => settle(http.get<T>(url, { headers: store.headers }))
      await post("/admin/features/catalog.addons", { enabled: true })
      const { productId } = await stockedProduct(container, shop, `ek-${String(Date.now())}`, 5)
      const saved = await post<{ addons: Addon[] }>(`/admin/products/${productId}/catalog`, {
        description_doc: doc("Uzun açıklama"),
        addons: [
          { kind: "text", label: "Kazıma", price: 35, text: { max_length: 20 } },
          {
            kind: "choice",
            label: "Kılıf",
            choices: [
              { label: "Siyah", price: 300 },
              { label: "Kahve", price: 250 },
            ],
          },
        ],
      })
      expect(saved.status).toBe(200)
      const turkish = await storeGet<{ addons: Addon[] }>(`/store/products/${productId}/addons`)
      const [text, choice] = turkish.data.addons
      if (!text || !choice?.choices) {
        throw new Error("add-ons not saved")
      }

      const bare = await storeGet<{ addons: Addon[]; translation: { complete: boolean } }>(
        `/store/products/${productId}/addons?locale=en`
      )
      expect(bare.data.translation.complete).toBe(false)
      expect(bare.data.addons.map((addon) => addon.label)).toEqual([null, null])
      expect(JSON.stringify(bare.data)).not.toMatch(/Kazıma|Kılıf|Siyah|Kahve/)

      // A price in a translation is refused, as an add-on the product lacks
      const priced = await post(`/admin/products/${productId}/catalog?locale=en`, {
        addon_texts: { [text.id]: { label: "Engraving", price: 1 } },
      })
      expect(priced.status).toBe(400)
      const unknown = await post(`/admin/products/${productId}/catalog?locale=en`, {
        addon_texts: { nope: { label: "Gift" } },
      })
      expect(unknown.status).toBe(400)

      const [black, brown] = choice.choices
      const written = await post(`/admin/products/${productId}/catalog?locale=en`, {
        addon_texts: {
          [text.id]: { label: "Engraving" },
          [choice.id]: {
            label: "Sheath",
            choices: { [black?.id ?? ""]: "Black", [brown?.id ?? ""]: "Brown" },
          },
        },
      })
      expect(written.status).toBe(200)
      const english = await storeGet<{ addons: Addon[]; translation: { complete: boolean } }>(
        `/store/products/${productId}/addons?locale=en`
      )
      expect(english.data.translation.complete).toBe(true)
      expect(english.data.addons[0]).toMatchObject({ label: "Engraving", price: 35 })
      expect(english.data.addons[1]?.choices).toEqual([
        { id: black?.id, label: "Black", price: 300 },
        { id: brown?.id, label: "Brown", price: 250 },
      ])
      const again = await storeGet(`/store/products/${productId}/addons`)
      expect(JSON.stringify(again.data)).toBe(JSON.stringify(turkish.data))
    })

    it("gives a listing's brand and badge in English, or leaves the Turkish out", async () => {
      const container = getContainer()
      const shop = await stockShop(container)
      const store = await createStorefront(container)
      const admin = await createAdminUser(http, container)
      const post = <T>(url: string, body: unknown) =>
        settle(http.post<T & { message?: string }>(url, body, { headers: admin.headers }))
      const storeGet = <T>(url: string) => settle(http.get<T>(url, { headers: store.headers }))
      const { productId } = await stockedProduct(container, shop, `marka-${String(Date.now())}`, 5)
      const brand = (await post<{ brand: { id: string } }>("/admin/brands", { name: "Kuzey" })).data
        .brand
      await post(`/admin/products/${productId}/brand`, { brand_id: brand.id })
      await post(`/admin/products/${productId}/catalog`, { badge: "Sınırlı" })
      await post("/admin/platform-settings/product_badges", { manual_enabled: true })
      const listUrl = `/store/products?id=${productId}&fields=%2Bbrand.name`
      const factsUrl = `/store/card-facts?id=${productId}`
      try {
        const turkish = await storeGet<{ products: { brand: { name: string } | null }[] }>(listUrl)
        expect(turkish.data.products[0]?.brand?.name).toBe("Kuzey")
        const turkishFacts = await storeGet<Facts>(factsUrl)
        expect(turkishFacts.data.facts[productId]?.badge).toEqual({
          kind: "manual",
          text: "Sınırlı",
        })

        const bare = await storeGet<{ products: { brand: unknown }[] }>(`${listUrl}&locale=en`)
        expect(bare.data.products[0]?.brand).toBe(null)
        const bareFacts = await storeGet<Facts>(`${factsUrl}&locale=en`)
        expect(bareFacts.data.facts[productId]?.badge?.text).toBeUndefined()

        await post(`/admin/brands/${brand.id}?locale=en`, { name: "North" })
        await post(`/admin/products/${productId}/catalog?locale=en`, { badge: "Limited" })
        const english = await storeGet<{ products: { brand: { name: string } | null }[] }>(
          `${listUrl}&locale=en`
        )
        expect(english.data.products[0]?.brand?.name).toBe("North")
        const englishFacts = await storeGet<Facts>(`${factsUrl}&locale=en`)
        expect(englishFacts.data.facts[productId]?.badge).toEqual({
          kind: "manual",
          text: "Limited",
        })

        const again = await storeGet(listUrl)
        expect(JSON.stringify(again.data)).toBe(JSON.stringify(turkish.data))
      } finally {
        // Settings outlive the database reset between tests (their cache)
        await post("/admin/platform-settings/product_badges", { manual_enabled: false })
      }
    })
  },
})
