import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import { eventually } from "../helpers/eventually"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"

jest.setTimeout(120 * 1000)

interface Resolution {
  type: string
  entity_type?: string
  entity_id?: string
  seo?: {
    title: string
    canonical: string | null
    robots: string
    hreflang: { locale: string; url: string }[]
  }
}

interface PageAnswer {
  page: { page_id: string; sections: Record<string, unknown>[]; synthesized?: true } | null
}

const help = {
  id: "yardim001",
  type: "help",
  title: "Hangi bıçak size uygun?",
  text: "Sorunuz varsa yazın.",
}
const english = { yardim001: { title: "Which knife suits you?", text: "Write to us." } }

/**
 * docs/24 C8: a content page in English is its design's sections in
 * English. It opens to the index (resolve finds it, `index,follow`, its own
 * canonical, the pair both ways) only once its language row is approved and
 * its design page is whole in English; before that, and while the design
 * has no entry for it (its Turkish body would be drawn), it is not found
 * in English (K10, K22). The Turkish page answers as before.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: { headers: Record<string, string> }
    let store: Storefront

    const post = <T>(url: string, body: unknown) =>
      settle(http.post<T & { message?: string }>(url, body, { headers: admin.headers }))
    const resolve = async (path: string, locale?: string) =>
      (
        await settle(
          http.get<Resolution>(
            `/store/seo/resolve?path=${encodeURIComponent(path)}${locale ? `&locale=${locale}` : ""}`,
            { headers: store.headers }
          )
        )
      ).data
    const layoutOf = (id: string, locale?: string) =>
      settle(
        http.get<PageAnswer>(
          `/store/storefront-layout/pages/${id}${locale ? `?locale=${locale}` : ""}`,
          { headers: store.headers }
        )
      )
    const publish = async () => {
      expect((await post("/admin/storefront-layout/publish", {})).status).toBe(200)
    }

    beforeEach(async () => {
      admin = await createAdminUser(http, getContainer())
      store = await createStorefront(getContainer())
    })

    it("opens a content page in English once its row and its design are whole there", async () => {
      expect(
        (
          await post("/admin/platform-settings/seo", {
            storefront_locales: ["en"],
            // Canonical and hreflang need the shop's host (none: both empty, every kind alike)
            canonical_host: "magaza.example.com",
          })
        ).status
      ).toBe(200)
      const made = await post<{ entry: { id: string; handle: string } }>("/admin/content", {
        kind: "page",
        title: "Hakkımızda",
      })
      expect(made.status).toBe(201)
      const { id, handle } = made.data.entry
      expect((await post(`/admin/content/${id}`, { status: "published" })).status).toBe(200)
      const trPath = `/${handle}`
      const slug = await settle(
        http.put<{ slugs: Record<string, { path: string } | null> }>(
          `/admin/seo/page/${id}/slugs/en`,
          { slug: "about-us" },
          { headers: admin.headers }
        )
      )
      expect(slug.status).toBe(200)
      const enPath = slug.data.slugs["en"]?.path ?? ""
      expect(enPath).toBe("/about-us")
      const row = await post<{ translation_status: string }>(`/admin/content/${id}?locale=en`, {
        title: "About us",
      })
      expect(row.status).toBe(200)
      expect(row.data.translation_status).toBe("approved")

      // The row is whole, but the design has no entry for the page: its Turkish body, closed
      expect(await resolve(enPath, "en")).toMatchObject({ type: "not_found" })
      expect((await layoutOf(id, "en")).data.page).toBeNull()
      const turkishBefore = await layoutOf(id)
      expect(turkishBefore.data.page).toMatchObject({ page_id: id, synthesized: true })
      expect((await layoutOf(id, "xx")).status).toBe(400)

      // An entry of its own, no English texts yet: its section is left out, the page closed
      const saved = await post("/admin/storefront-layout", {
        document: { header: [], home: [], footer: [], pages: [{ page_id: id, sections: [help] }] },
      })
      expect(saved.status).toBe(200)
      await publish()
      const bare = await layoutOf(id, "en")
      expect(bare.data.page).toEqual({ page_id: id, sections: [] })
      expect(await resolve(enPath, "en")).toMatchObject({ type: "not_found" })

      // Its English texts go live with the design: open, indexed, paired with the Turkish page
      const texts = await post("/admin/storefront-layout/texts?locale=en", { texts: english })
      expect(texts.status).toBe(200)
      await publish()
      const open = await eventually(
        () => resolve(enPath, "en"),
        (answer) => answer.type === "entity"
      )
      expect(open).toMatchObject({ type: "entity", entity_type: "page", entity_id: id })
      expect(open.seo?.robots).toBe("index,follow")
      expect(open.seo?.title).toContain("About us")
      expect(open.seo?.canonical).toMatch(/\/en\/about-us$/)
      const locales = (open.seo?.hreflang ?? []).map((each) => each.locale)
      expect(locales).toEqual(expect.arrayContaining(["tr", "en"]))

      const shown = await layoutOf(id, "en")
      expect(shown.data.page?.sections).toMatchObject([
        { id: "yardim001", title: "Which knife suits you?", text: "Write to us." },
      ])
      const words = JSON.stringify(shown.data.page)
      for (const turkishWord of ["Hangi bıçak", "Sorunuz"]) {
        expect(words).not.toContain(turkishWord)
      }

      // The Turkish page: its own words, and the English page named in its set
      const turkish = await layoutOf(id)
      expect(turkish.data.page?.sections).toMatchObject([
        { id: "yardim001", title: "Hangi bıçak size uygun?" },
      ])
      const tr = await resolve(trPath)
      expect(tr).toMatchObject({ type: "entity", entity_id: id })
      expect((tr.seo?.hreflang ?? []).map((each) => each.locale)).toEqual(
        expect.arrayContaining(["tr", "en"])
      )
    })
  },
})
