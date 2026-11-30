import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { layoutDocument } from "../../../../lib/storefront/layout"
import { storeContentEntry } from "../../content/read"
import { previewRow, sessionRow } from "../access"
import { storePageLayout } from "../../../../workflows/storefront/layout-page-read"
import { draftLayoutTexts } from "../../../../workflows/storefront/layout-texts-draft"
import { GET as previewPage } from "../preview/[token]/pages/[id]/route"
import { GET as sessionPage } from "../session/[token]/pages/[id]/route"

/**
 * A content page's draft layout in the theme editor's English preview
 * (adr/0089 Ek C5): the signed link's and the live session's per-page
 * reads take `?locale=` as their design reads do (checked, a language the
 * storefront does not serve a 400 before the token is looked at), put the
 * language's draft texts in place, leave out a section lacking a required
 * one, and never answer the Turkish text in its stead.
 */

const PAGE = "cnt_01KABOUT0000000000000000"
const OTHER = "cnt_01KOTHER0000000000000000"

jest.mock("../../../../workflows/storefront/layout-texts-draft", () => ({
  draftLayoutTexts: jest.fn(),
}))
jest.mock("../../../../workflows/storefront/layout-page-read", () => ({
  ...jest.requireActual<object>("../../../../workflows/storefront/layout-page-read"),
  contentPageOf: jest.fn((_: unknown, id: string) => Promise.resolve({ id, live: true })),
  storePageLayout: jest.fn(
    (_: unknown, design: { document: { pages: { page_id: string; sections: unknown[] }[] } }) =>
      Promise.resolve({ page_id: PAGE, sections: design.document.pages[0]?.sections ?? [] })
  ),
}))
jest.mock("../access", () => ({
  previewRow: jest.fn(),
  sessionRow: jest.fn(),
}))
jest.mock("../../content/read", () => ({
  storeContentEntry: jest.fn(() => Promise.resolve({ id: PAGE, kind: "page", title: "About" })),
}))
// The stored draft read as it is
jest.mock("../../../../lib/storefront/layout", () => ({
  ...jest.requireActual<object>("../../../../lib/storefront/layout"),
  readStoredLayoutTexts: (stored: unknown) => ({ document: stored, text_at: {} }),
}))

const stats = {
  id: "rakamlar03",
  type: "stats",
  title: "Rakamlarla biz",
  items: [
    { value: "20 yıl", label: "Tecrübe" },
    { value: "10.000+", label: "Mutlu müşteri" },
  ],
}
const steps = {
  id: "adimlar03",
  type: "steps",
  items: [{ title: "Seçin" }, { title: "Sipariş verin" }, { title: "Teslim alın" }],
}
const draft = layoutDocument.parse({ pages: [{ page_id: PAGE, sections: [stats, steps] }] })
const row = { id: "sfl_1", draft }

async function call(route: typeof previewPage, id: string, locale?: string) {
  const req = {
    params: { id, token: "sfl_token" },
    scope: {},
    publishable_key_context: { sales_channel_ids: ["sc_1"] },
    ...(locale === undefined ? {} : { locale }),
  } as unknown as MedusaStoreRequest
  const headers: Record<string, string> = {}
  let body: unknown
  const res = {
    setHeader: jest.fn((name: string, value: string) => {
      headers[name] = value
    }),
    json: jest.fn((value: unknown) => {
      body = value
    }),
  } as unknown as MedusaResponse
  await route(req, res)
  return { body: body as { page: { sections: unknown[] } | null }, headers }
}

describe.each([
  ["the signed design link's", previewPage],
  ["the live session's", sessionPage],
])("%s read of a content page in another language", (_, route) => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(previewRow).mockResolvedValue(row as never)
    jest.mocked(sessionRow).mockResolvedValue({ row, edition: "e1" } as never)
    jest.mocked(draftLayoutTexts).mockResolvedValue({
      rakamlar03: {
        "items.0.value": "20 years",
        "items.0.label": "Experience",
        "items.1.value": "10,000+",
        "items.1.label": "Happy customers",
      },
    })
  })

  it("puts the language's draft texts in place and leaves out a section lacking one", async () => {
    const { body, headers } = await call(route, PAGE, "en")
    expect(headers["Cache-Control"]).toBe("private, no-store")
    expect(draftLayoutTexts).toHaveBeenCalledWith({}, "en")
    expect(body.page?.sections).toEqual([
      expect.objectContaining({
        id: "rakamlar03",
        items: [
          expect.objectContaining({ value: "20 years", label: "Experience" }),
          expect.objectContaining({ value: "10,000+", label: "Happy customers" }),
        ],
      }),
    ])
    // The steps lack English; the optional title too: neither shown in Turkish
    const words = JSON.stringify(body.page)
    for (const turkish of ["Rakamlarla", "Tecrübe", "Seçin"]) {
      expect(words).not.toContain(turkish)
    }
    // Links and records hydrated in the language
    expect(jest.mocked(storePageLayout).mock.calls[0]?.[6]).toBe("en")
  })

  it("is null for a page the draft does not lay out of its own sections", async () => {
    const { body } = await call(route, OTHER, "en")
    expect(body.page).toBeNull()
    expect(storePageLayout).not.toHaveBeenCalled()
  })

  it("reads the Turkish draft as before when no language is asked", async () => {
    const { body } = await call(route, PAGE)
    expect(draftLayoutTexts).not.toHaveBeenCalled()
    expect(jest.mocked(storePageLayout).mock.calls[0]).toHaveLength(4)
    expect(JSON.stringify(body.page)).toContain("Tecrübe")
  })

  it("refuses a language the storefront does not serve, before the token is read", async () => {
    await expect(call(route, PAGE, "de")).rejects.toMatchObject({
      safeMessage: "seo.locale_invalid",
      field: "locale",
    })
    expect(previewRow).not.toHaveBeenCalled()
    expect(sessionRow).not.toHaveBeenCalled()
    expect(storePageLayout).not.toHaveBeenCalled()
  })
})

describe("the live session's page itself in another language", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(sessionRow).mockResolvedValue({ row, edition: "e1" } as never)
    jest.mocked(draftLayoutTexts).mockResolvedValue({})
  })

  it("reads the entry in the language (its approved row, else a 404), Turkish when none is asked", async () => {
    await call(sessionPage, PAGE, "en")
    expect(storeContentEntry).toHaveBeenLastCalledWith({}, PAGE, { draft: true, locale: "en" })
    await call(sessionPage, PAGE)
    expect(storeContentEntry).toHaveBeenLastCalledWith({}, PAGE, { draft: true, locale: "tr" })
  })
})
