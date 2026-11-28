import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createTranslationsWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront, createTestProduct } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"

jest.setTimeout(120 * 1000)

const TR = { title: "Şef bıçağı", description: "El yapımı şam çeliği şef bıçağı." }
const EN = { title: "Chef's knife", description: "Handmade Damascus steel chef's knife." }

interface ProductBody {
  product: { id: string; title: string; description: string | null }
}

async function productIdOf(container: MedusaContainer, handle: string): Promise<string> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id"],
    filters: { handle },
  })
  const id = (data[0] as { id?: string } | undefined)?.id
  if (!id) {
    throw new Error(`no product ${handle}`)
  }
  return id
}

/** A published product with Turkish title and description; returns its id. */
async function turkishProduct(container: MedusaContainer, store: Storefront, handle: string) {
  await createTestProduct(container, store.salesChannelId, { handle, price: 100 })
  const id = await productIdOf(container, handle)
  await updateProductsWorkflow(container).run({ input: { selector: { id }, update: TR } })
  return id
}

/**
 * docs/24 §3 C1: Medusa 2.22.7's Translation module is on by default. A
 * core entity's English is a `translation` row (`reference: "product"`,
 * `locale_code: "en"`), and the Store API answers in it for `?locale=en`
 * alone; the `x-medusa-locale` header is dropped (`http/store-locale.ts`).
 * Medusa falls back to the Turkish text field by field when no English is
 * kept, and says nothing about it: the storefront's completeness check
 * (C5, docs/24 §5 row 3) must not take a 200 here as "translated".
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let store: Storefront
    let translatedId: string
    let untranslatedId: string

    beforeEach(async () => {
      const container = getContainer()
      store = await createStorefront(container)
      translatedId = await turkishProduct(container, store, "ceviri-sef-bicagi")
      untranslatedId = await turkishProduct(container, store, "cevirisiz-sef-bicagi")
      await createTranslationsWorkflow(container).run({
        input: {
          translations: [
            {
              reference: "product",
              reference_id: translatedId,
              locale_code: "en",
              translations: EN,
            },
          ],
        },
      })
    })

    const product = async (id: string, query = "", headers: Record<string, string> = {}) => {
      const answer = await settle(
        http.get<ProductBody>(`/store/products/${id}?fields=id,title,description${query}`, {
          headers: { ...store.headers, ...headers },
        })
      )
      expect(answer.status).toBe(200)
      const { title, description } = answer.data.product
      return { title, description }
    }

    it("answers in English for ?locale=en", async () => {
      expect(await product(translatedId, "&locale=en")).toEqual(EN)
    })

    it("answers in Turkish without ?locale", async () => {
      expect(await product(translatedId)).toEqual(TR)
    })

    it("answers in Turkish for the x-medusa-locale header alone", async () => {
      expect(await product(translatedId, "", { "x-medusa-locale": "en" })).toEqual(TR)
    })

    it("matches the locale code exactly: en-US is not en", async () => {
      expect(await product(translatedId, "&locale=en-US")).toEqual(TR)
    })

    it("falls back to Turkish, silently, for a product kept without English", async () => {
      expect(await product(untranslatedId, "&locale=en")).toEqual(TR)
    })

    describe("POST /admin/translations/batch", () => {
      let headers: Record<string, string>

      beforeEach(async () => {
        headers = (await createAdminUser(http, getContainer())).headers
      })

      const batch = (body: unknown) =>
        settle(http.post("/admin/translations/batch", body, { headers }))

      it("stores a translation in a storefront language", async () => {
        const answer = await batch({
          create: [
            {
              reference: "product",
              reference_id: untranslatedId,
              locale_code: "en",
              translations: { title: "Plain knife" },
            },
          ],
        })
        expect(answer.status).toBe(200)
        expect((await product(untranslatedId, "&locale=en")).title).toBe("Plain knife")
      })

      it.each(["fr-FR", "tr", "en-US"])("refuses a translation into %s", async (locale) => {
        const answer = await batch({
          create: [
            {
              reference: "product",
              reference_id: untranslatedId,
              locale_code: locale,
              translations: { title: "x" },
            },
          ],
        })
        expect(answer.status).toBe(400)
        expect((answer.data as { message?: string }).message).toBe(
          "translations.locale_unsupported"
        )
      })
    })
  },
})
