import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"

jest.setTimeout(120 * 1000)

type Section = Record<string, unknown> & { id: string; type: string }

interface StoreLayout {
  layout: {
    header: Section[]
    home: Section[]
    translation?: { locale: string; pages: Record<string, unknown>; incomplete: string[] }
  }
}

interface AdminTexts {
  texts: {
    locale: string
    translation_status: string | null
    draft: Record<string, Record<string, unknown>>
    parts: { key: string; slots: { key: string; required: boolean; source: unknown }[] }[]
    reports: { key: string; complete: boolean; missing: string[] }[]
    pages: { home: boolean; shell: boolean }
  }
  message?: string
}

const bar = { id: "duyuru0001", type: "announcement_bar", lines: ["Kargo bedava"] }
const stats = {
  id: "rakamlar01",
  type: "stats",
  title: "Rakamlarla biz",
  items: [
    { value: "20 yıl", label: "Tecrübe" },
    { value: "10.000+", label: "Mutlu müşteri" },
  ],
}
const steps = {
  id: "adimlar01",
  type: "steps",
  items: [{ title: "Seçin" }, { title: "Sipariş verin" }, { title: "Teslim alın" }],
}
const english = {
  duyuru0001: { "lines.0": "Free shipping" },
  rakamlar01: {
    "items.0.value": "20 years",
    "items.0.label": "Experience",
    "items.1.value": "10,000+",
    "items.1.label": "Happy customers",
  },
}

/** adr/0089 Ek C5: the design's texts by language, published with the design. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient

    it("keeps English texts beside the design and serves them only under ?locale=en", async () => {
      const container = getContainer()
      const owner = await createAdminUser(http, container)
      const store = await createStorefront(container)
      const asOwner = { headers: owner.headers }
      const saved = await settle(
        http.post(
          "/admin/storefront-layout",
          {
            document: {
              header: [bar],
              home: [stats, steps],
              footer: [],
              product: [],
              category: [],
            },
          },
          asOwner
        )
      )
      expect(saved.status).toBe(200)

      const post = (locale: string, body: Record<string, unknown>) =>
        settle(
          http.post<AdminTexts>(`/admin/storefront-layout/texts?locale=${locale}`, body, asOwner)
        )
      const source = await post("tr", { texts: english })
      const tooLong = await post("en", { texts: { rakamlar01: { title: "x".repeat(61) } } })
      const written = await post("en", { texts: english })

      expect(source.status).toBe(400)
      expect(source.data.message).toBe("translation.locale_is_source")
      expect(tooLong.status).toBe(400)
      expect(tooLong.data.message).toBe("storefront_layout.text_invalid")
      expect(written.status).toBe(200)
      expect(written.data.texts).toMatchObject({
        locale: "en",
        translation_status: "approved",
        draft: english,
        pages: { home: false, shell: true },
      })
      expect(
        written.data.texts.parts.find((part) => part.key === "rakamlar01")?.slots
      ).toContainEqual({ key: "items.0.label", kind: "text", required: true, source: "Tecrübe" })
      expect(written.data.texts.reports.find((report) => report.key === "adimlar01")).toMatchObject(
        {
          complete: false,
          missing: ["items.0.title", "items.1.title", "items.2.title"],
        }
      )

      // Nothing reaches shoppers before the design is published
      const before = await settle(
        http.get<StoreLayout>("/store/storefront-layout?locale=en", { headers: store.headers })
      )
      expect(before.data.layout.home.map((section) => section.id)).not.toContain("rakamlar01")

      expect(
        (await settle(http.post("/admin/storefront-layout/publish", {}, asOwner))).status
      ).toBe(200)
      const turkish = await settle(
        http.get<StoreLayout>("/store/storefront-layout", { headers: store.headers })
      )
      const inEnglish = await settle(
        http.get<StoreLayout>("/store/storefront-layout?locale=en", { headers: store.headers })
      )
      const unknown = await settle(
        http.get<StoreLayout>("/store/storefront-layout?locale=xx", { headers: store.headers })
      )

      // The Turkish answer as before: every section, its words, no translation key
      expect(turkish.data.layout.header).toMatchObject([
        { id: "duyuru0001", lines: ["Kargo bedava"] },
      ])
      expect(turkish.data.layout.home.map((section) => section.id)).toEqual([
        "rakamlar01",
        "adimlar01",
      ])
      expect(turkish.data.layout.home[0]).toMatchObject({ title: "Rakamlarla biz" })
      expect(turkish.data.layout).not.toHaveProperty("translation")

      // English: its texts only; the steps without theirs left out, the optional title too
      expect(inEnglish.status).toBe(200)
      expect(inEnglish.data.layout.header).toMatchObject([
        { id: "duyuru0001", lines: ["Free shipping"] },
      ])
      expect(inEnglish.data.layout.home).toHaveLength(1)
      expect(inEnglish.data.layout.home[0]).toMatchObject({
        id: "rakamlar01",
        title: null,
        items: [
          { value: "20 years", label: "Experience" },
          { value: "10,000+", label: "Happy customers" },
        ],
      })
      expect(inEnglish.data.layout.translation).toMatchObject({
        locale: "en",
        pages: { home: false, shell: true },
        incomplete: ["adimlar01"],
      })
      const words = JSON.stringify(inEnglish.data.layout)
      for (const turkishWord of ["Kargo bedava", "Rakamlarla", "Tecrübe", "Seçin"]) {
        expect(words).not.toContain(turkishWord)
      }
      expect(unknown.status).toBe(400)
    })
  },
})
