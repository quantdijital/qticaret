import type { MedusaStoreRequest } from "@medusajs/framework/http"
import { layoutDocument } from "../../../../lib/storefront/layout"
import { storeLayout } from "../../../../workflows/storefront/layout-read"
import { layoutTextRow } from "../../../../workflows/storefront/layout-texts"
import { draftMenus } from "../../../../workflows/storefront/menus-read"
import { draftMenusIn } from "../../../../workflows/storefront/menus-localized"
import { draftLayout } from "../draft"

/**
 * The draft a preview reads (adr/0049, adr/0065) in another storefront
 * language (adr/0089 Ek C5): that language's draft texts in place, a
 * section missing a required one left out, the live menus in it; the
 * default language's read is today's.
 */

jest.mock("../../../../workflows/storefront/layout-read", () => ({
  storeLayout: jest.fn((_scope: unknown, doc: { home: unknown[] }) =>
    Promise.resolve({ home: doc.home, settings: { theme: "atolye" } })
  ),
}))
jest.mock("../../../../workflows/storefront/layout-texts", () => ({ layoutTextRow: jest.fn() }))
jest.mock("../../../../workflows/storefront/menus-read", () => ({
  draftMenus: jest.fn(() => Promise.resolve([{ id: "draft_menu" }])),
}))
jest.mock("../../../../workflows/storefront/menus-localized", () => ({
  draftMenusIn: jest.fn(() => Promise.resolve([{ id: "draft_menu_en" }])),
}))

// The stored draft read as it is: the menu set only needs to be there
jest.mock("../../../../lib/storefront/layout", () => ({
  ...jest.requireActual<object>("../../../../lib/storefront/layout"),
  readStoredLayout: (stored: unknown) => stored,
}))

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
const parsed = layoutDocument.parse({ home: [stats, steps] })
const draft = { ...parsed, settings: { ...parsed.settings, menus: [{ id: "menu" }] } }
const row = { id: "sfl_1", draft } as never
const req = {
  scope: {},
  publishable_key_context: { sales_channel_ids: ["sc_1"] },
} as unknown as MedusaStoreRequest

describe("the preview's draft in a storefront language", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("reads the default language as before: Turkish texts, the draft's menus, no report", async () => {
    const layout = await draftLayout(req, row)
    expect(layoutTextRow).not.toHaveBeenCalled()
    expect(draftMenus).toHaveBeenCalled()
    expect(jest.mocked(storeLayout).mock.calls[0]).toHaveLength(3)
    expect(layout).not.toHaveProperty("translation")
    expect(layout.settings.menus).toEqual([{ id: "draft_menu" }])
    expect(layout.home).toEqual(parsed.home)
  })

  it("puts the language's draft texts in place and leaves out a section missing one", async () => {
    jest.mocked(layoutTextRow).mockResolvedValue({
      draft: {
        rakamlar01: {
          "items.0.value": "20 years",
          "items.0.label": "Experience",
          "items.1.value": "10,000+",
          "items.1.label": "Happy customers",
        },
      },
    } as never)
    const layout = await draftLayout(req, row, "en")
    expect(layoutTextRow).toHaveBeenCalledWith(req.scope, "en")
    // The steps section has no English: not drawn in it (K22), never in Turkish instead
    expect(layout.home).toEqual([
      expect.objectContaining({
        id: "rakamlar01",
        items: [
          expect.objectContaining({ value: "20 years", label: "Experience" }),
          expect.objectContaining({ value: "10,000+", label: "Happy customers" }),
        ],
      }),
    ])
    // The optional title has no English: left out of the section, not shown in Turkish
    expect(JSON.stringify(layout.home)).not.toContain("Rakamlarla")
    expect(jest.mocked(storeLayout).mock.calls[0]?.[5]).toBe("en")
    // The draft's menu set in the language (its places' words), never the Turkish one
    expect(draftMenus).not.toHaveBeenCalled()
    expect(draftMenusIn).toHaveBeenCalledWith(req.scope, [{ id: "menu" }], "en")
    expect(layout.settings.menus).toEqual([{ id: "draft_menu_en" }])
    expect(layout).toMatchObject({
      translation: {
        locale: "en",
        pages: { home: false },
        incomplete: ["adimlar01"],
      },
    })
  })

  it("leaves the live menus in the language to the storefront when the draft has no set", async () => {
    jest.mocked(layoutTextRow).mockResolvedValue(null)
    const plain = { id: "sfl_1", draft: parsed } as never
    const layout = await draftLayout(req, plain, "en")
    expect(draftMenusIn).not.toHaveBeenCalled()
    expect(layout.settings.menus).toBeNull()
  })

  it("draws a language never saved with no section that needs words", async () => {
    jest.mocked(layoutTextRow).mockResolvedValue(null)
    const layout = await draftLayout(req, row, "en")
    expect(layout.home).toEqual([])
    expect(layout).toMatchObject({ translation: { incomplete: ["rakamlar01", "adimlar01"] } })
  })
})
