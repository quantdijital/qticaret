import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { englishLegalReady } from "../../src/workflows/legal/translations"
import { createAdminUser } from "../helpers/admin"
import { eventually } from "../helpers/eventually"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { readyCart } from "../helpers/paytr"
import { stockShop, stockedProduct } from "../helpers/stock"
import type { StockShop } from "../helpers/stock"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"
import { loadTrAddressFixture } from "../helpers/tr-address"

jest.setTimeout(120 * 1000)

const COD = "pp_cod_cod"

const doc = (...texts: string[]) => ({
  type: "doc",
  content: texts.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
})

interface Document {
  version: number
  locale?: string
  title: string
  html: string
  body_hash?: string
  source?: { locale: string; title: string }
}

interface Record_ {
  consent: {
    documents: { kind: string; version: number; locale: string }[]
    copies: { kind: string; version: number; locale: string }[]
  } | null
}

/** docs/24 E1: the order contracts in English, read, accepted and kept in the language shown. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let shop: StockShop
    let storefront: Storefront
    let variantId: string
    let admin: { headers: Record<string, string> }

    const asAdmin = <T>(method: "get" | "post", url: string, body: unknown = {}) =>
      settle(
        method === "get"
          ? http.get<T & { message?: string }>(url, { headers: admin.headers })
          : http.post<T & { message?: string }>(url, body, { headers: admin.headers })
      )
    const asStore = <T>(url: string) =>
      settle(http.get<T & { message?: string }>(url, { headers: storefront.headers }))
    const publish = async (kind: string, title: string, ...texts: string[]) => {
      await asAdmin("post", `/admin/legal-documents/${kind}/draft`, { title, body: doc(...texts) })
      const published = await asAdmin("post", `/admin/legal-documents/${kind}/publish`)
      if (published.status !== 200) {
        throw new Error(`publishing ${kind} answered ${String(published.status)}`)
      }
    }
    const translate = (kind: string, title: string, status: string | null, ...texts: string[]) =>
      asAdmin<{ translation: { translation_status: string } }>(
        "post",
        `/admin/legal-documents/${kind}/translations/en`,
        { title, body: doc(...texts), ...(status ? { translation_status: status } : {}) }
      )
    // The texts the checkout shows, with the hashes it sends back
    const shownHashes = async (cartId: string) => {
      const kinds = ["distance_sales", "pre_information"]
      const shown = await Promise.all(
        kinds.map((kind) =>
          asStore<{ document: Document }>(
            `/store/carts/${cartId}/legal/${kind}?payment=cash_on_delivery&locale=en`
          )
        )
      )
      return Object.fromEntries(kinds.map((kind, i) => [kind, shown[i]?.data.document.body_hash]))
    }
    const accept = (cartId: string, locale: string, hashes: Record<string, string | undefined>) =>
      settle(
        http.post<{ consent: { documents: { locale: string }[] }; message?: string }>(
          `/store/carts/${cartId}/legal-consents`,
          {
            documents: ["distance_sales", "pre_information"].map((kind) => ({
              kind,
              version: 1,
              locale,
              body_hash: hashes[kind],
            })),
          },
          { headers: storefront.headers }
        )
      )
    const start = (cartId: string) =>
      settle(
        http.post<{ message?: string }>(
          `/store/carts/${cartId}/payment-session`,
          { provider_id: COD },
          { headers: storefront.headers }
        )
      )

    beforeEach(async () => {
      const container = getContainer()
      await loadTrAddressFixture(container)
      shop = await stockShop(container)
      storefront = await createStorefront(container)
      variantId = (await stockedProduct(container, shop, `kupa-${String(Date.now())}`, 10, 120))
        .variantId
      admin = await createAdminUser(http, container)
      await asAdmin("post", "/admin/platform-settings/cash_on_delivery", {
        fee_type: "none",
        fee_value: 0,
        max_amount: 100_000,
        shipping_option_ids: [shop.shippingOptionId],
      })
      await asAdmin("post", "/admin/features/payments.cash_on_delivery", { enabled: true })
    })

    it("serves, accepts and keeps the approved English texts; Turkish answers stay as they were", async () => {
      const container = getContainer()
      const unpublished = await translate("distance_sales", "Contract", null, "Buyer {alıcı_adı}.")
      await publish("distance_sales", "Mesafeli satış sözleşmesi", "Alıcı {alıcı_adı}.")
      await publish("pre_information", "Ön bilgilendirme formu", "Adres: {teslimat_adresi}.")
      const starter = await asAdmin<{ starter: { title: string } }>(
        "get",
        "/admin/legal-documents/pre_information/translations/en/starter"
      )
      const noStarter = await asAdmin(
        "get",
        "/admin/legal-documents/cookie_policy/translations/en/starter"
      )
      const turkishTarget = await asAdmin(
        "get",
        "/admin/legal-documents/distance_sales/translations/tr"
      )
      const draft = await translate("distance_sales", "Contract", "draft", "Buyer {alıcı_adı}.")
      const whileDraft = await asStore(`/store/legal/distance_sales?locale=en`)
      const readyBefore = await englishLegalReady(container)
      await translate("distance_sales", "Distance Sales Agreement", null, "Buyer {alıcı_adı}.")
      await translate(
        "pre_information",
        "Preliminary Information Form",
        null,
        "Address: {teslimat_adresi}."
      )
      const readyAfter = await englishLegalReady(container)
      const read = await asAdmin<{
        translation: { source: { version: number }; translation: { translation_status: string } }
      }>("get", "/admin/legal-documents/distance_sales/translations/en")
      const english = await asStore<{ document: Document }>(`/store/legal/distance_sales?locale=en`)
      const turkish = await asStore<{ document: Document }>(`/store/legal/distance_sales`)

      const cartId = await readyCart(container, shop, variantId)
      const shown = await asStore<{ document: Document }>(
        `/store/carts/${cartId}/legal/distance_sales?payment=cash_on_delivery&locale=en`
      )
      const firstHashes = await shownHashes(cartId)
      const unhashed = await accept(cartId, "en", {})
      const accepted = await accept(cartId, "en", firstHashes)
      // Edited as a draft: the approved text keeps being served, unchanged
      await translate("distance_sales", "Draft words", "draft", "Draft. Buyer {alıcı_adı}.")
      const duringEdit = await asStore<{ document: Document }>(
        `/store/legal/distance_sales?locale=en`
      )
      const stillStands = await accept(cartId, "en", firstHashes)
      // Approved again with other words: the shopper accepts it anew
      await translate("distance_sales", "Distance Sales Agreement", null, "New. Buyer {alıcı_adı}.")
      const outdated = await start(cartId)
      // The page shown before the new words: its hash no longer matches
      const stale = await accept(cartId, "en", firstHashes)
      await accept(cartId, "en", await shownHashes(cartId))
      const started = await start(cartId)
      const completed = await settle(
        http.post<{ order?: { id: string } }>(
          `/store/carts/${cartId}/complete`,
          {},
          { headers: storefront.headers }
        )
      )
      const orderId = completed.data.order?.id ?? ""
      const record = await eventually(
        async () => (await asAdmin<Record_>("get", `/admin/orders/${orderId}/legal`)).data,
        (data) => (data.consent?.copies.length ?? 0) === 2
      )
      const copy = await asAdmin<{ document: { html: string; locale: string; intact: boolean } }>(
        "get",
        `/admin/orders/${orderId}/legal/distance_sales`
      )

      expect(unpublished.status).toBe(409)
      expect(unpublished.data.message).toBe("legal.translation_unpublished")
      expect(starter.status).toBe(200)
      expect(starter.data.starter.title).toBe("Preliminary Information Form")
      expect(noStarter.status).toBe(404)
      expect(turkishTarget.status).toBe(400)
      expect(draft.data.translation.translation_status).toBe("draft")
      expect(whileDraft.status).toBe(404)
      expect(readyBefore).toBe(false)
      expect(readyAfter).toBe(true)
      expect(read.data.translation).toMatchObject({
        source: { version: 1 },
        translation: { translation_status: "approved" },
      })
      expect(english.status).toBe(200)
      expect(english.data.document).toMatchObject({
        version: 1,
        locale: "en",
        title: "Distance Sales Agreement",
        source: { locale: "tr", title: "Mesafeli satış sözleşmesi" },
      })
      // The Turkish answer has no language keys: as before
      expect(turkish.data.document.title).toBe("Mesafeli satış sözleşmesi")
      expect(turkish.data.document).not.toHaveProperty("locale")
      expect(turkish.data.document).not.toHaveProperty("source")
      expect(shown.data.document).toMatchObject({ locale: "en", version: 1 })
      expect(shown.data.document.html).toContain("Buyer Ayşe Yılmaz.")
      expect(shown.data.document.body_hash).toMatch(/^[a-f0-9]{64}$/)
      expect(unhashed.status).toBe(409)
      expect(unhashed.data.message).toBe("legal.version_changed")
      expect(accepted.status).toBe(200)
      expect(accepted.data.consent.documents.map((each) => each.locale)).toEqual(["en", "en"])
      expect(duringEdit.data.document.title).toBe("Distance Sales Agreement")
      expect(duringEdit.data.document.html).not.toContain("Draft.")
      expect(stillStands.status).toBe(200)
      expect(outdated.data.message).toBe("legal.version_changed")
      expect(stale.status).toBe(409)
      expect(stale.data.message).toBe("legal.version_changed")
      expect(started.status).toBe(200)
      expect(completed.status).toBe(200)
      expect(record.consent?.documents).toEqual([
        { kind: "distance_sales", version: 1, locale: "en" },
        { kind: "pre_information", version: 1, locale: "en" },
      ])
      expect(record.consent?.copies.map((each) => each.locale)).toEqual(["en", "en"])
      expect(copy.data.document).toMatchObject({ locale: "en", intact: true })
      expect(copy.data.document.html).toContain("New. Buyer Ayşe Yılmaz.")
    })
  },
})
