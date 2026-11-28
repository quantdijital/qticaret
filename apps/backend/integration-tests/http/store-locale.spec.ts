import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront, createTestProduct } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"

jest.setTimeout(120 * 1000)

/**
 * docs/24 §3 "0" (PR 0-2), §7 K24: the Store API's language comes from
 * `?locale=` alone. A shared cache keys these answers by their URL, so an
 * `x-medusa-locale` header must change nothing in the body. The guard
 * matters once Medusa's translations are on (2.22.7 turns them on by
 * default); today the bodies are equal either way, and stay so.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let store: Storefront

    beforeEach(async () => {
      const container = getContainer()
      store = await createStorefront(container)
      await createTestProduct(container, store.salesChannelId, {
        handle: "dil-basligi",
        price: 100,
      })
    })

    const body = async (url: string, extra: Record<string, string> = {}) => {
      const answer = await settle(http.get(url, { headers: { ...store.headers, ...extra } }))
      expect(answer.status).toBe(200)
      return answer.data
    }

    it.each([
      "/store/products?handle=dil-basligi&fields=id,title,handle,description",
      "/store/product-categories?fields=id,name,handle",
      "/store/collections",
    ])("answers %s the same with and without x-medusa-locale", async (url) => {
      const plain = await body(url)
      expect(await body(url, { "x-medusa-locale": "en" })).toEqual(plain)
      expect(await body(url, { "x-medusa-locale": "en-US" })).toEqual(plain)
    })

    it("still takes the language from the query", async () => {
      const url = "/store/products?handle=dil-basligi&fields=id,title,handle"
      // No translations yet: the query names a language and the answer is still whole
      expect(await body(`${url}&locale=en`, { "x-medusa-locale": "tr" })).toEqual(await body(url))
    })

    /**
     * Medusa's applyLocale threw on a `locale` that qs parses to an array or
     * object and the request was never answered (patches/
     * @medusajs__framework@2.22.7.patch). Now a fast 400 in our error shape:
     * a client asking for two languages at once is told so, rather than
     * served the default language under a URL that names another.
     */
    it.each(["locale=a&locale=b", "locale[]=en", "locale[x]=1"])(
      "answers ?%s at once with 400 invalid_data",
      async (query) => {
        const answer = await settle(
          http.get<{ type?: string }>(`/store/products?${query}`, {
            headers: store.headers,
            timeout: 5000,
          })
        )
        expect(answer.status).toBe(400)
        expect(answer.data.type).toBe("invalid_data")
      }
    )
  },
})
