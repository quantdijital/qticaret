import { beforeEach, describe, expect, it, vi } from "vitest"
import type { StoreLayout, StoreLayoutTranslation } from "@qticaret/types"
import { isLayoutPageComplete } from "@/lib/i18n/page-complete"

const storePublicGet = vi.fn()
vi.mock("@/lib/store-api/server", () => ({ storePublicGet, storeGet: vi.fn() }))

const PAGE = "cnt_01KABOUT0000000000000000"
const translation = (
  pages: Partial<StoreLayoutTranslation["pages"]> = {}
): StoreLayoutTranslation => ({
  locale: "en",
  pages: { shell: true, home: true, product: true, category: false, pages: {}, ...pages },
  incomplete: [],
})

describe("whether a page's design is whole in a language (adr/0089 Ek C5)", () => {
  it("takes the default language as whole: it is the source", () => {
    expect(isLayoutPageComplete({}, "tr", "home")).toBe(true)
  })

  it("never guesses: no translation answer, or another language's, is not whole", () => {
    expect(isLayoutPageComplete({}, "en", "home")).toBe(false)
    expect(
      isLayoutPageComplete({ translation: { ...translation(), locale: "de" } }, "en", "home")
    ).toBe(false)
  })

  it("needs the shell and the page's own sections", () => {
    expect(isLayoutPageComplete({ translation: translation() }, "en", "home")).toBe(true)
    expect(isLayoutPageComplete({ translation: translation() }, "en", "category")).toBe(false)
    expect(
      isLayoutPageComplete({ translation: translation({ shell: false }) }, "en", "product")
    ).toBe(false)
  })

  it("reads a content page by its id; one without own sections draws only the shell", () => {
    const layout = { translation: translation({ pages: { [PAGE]: false } }) }
    expect(isLayoutPageComplete(layout, "en", { page_id: PAGE })).toBe(false)
    expect(isLayoutPageComplete(layout, "en", { page_id: "cnt_01KOTHER000000000000000" })).toBe(
      true
    )
  })
})

describe("the design read in the request's language", () => {
  beforeEach(() => {
    storePublicGet.mockReset()
  })

  it("asks the default language as before and another under ?locale=", async () => {
    const english: Partial<StoreLayout> = { home: [], translation: translation({ home: false }) }
    storePublicGet.mockImplementation((_path: string, query?: Record<string, string>) =>
      Promise.resolve({ layout: query?.["locale"] === "en" ? english : { home: [] } })
    )
    const { isPageComplete } = await import("@/lib/i18n/page-complete-server")
    const { storefrontLayout } = await import("@/lib/store-api/requests")

    await storefrontLayout()
    expect(storePublicGet).toHaveBeenLastCalledWith("/store/storefront-layout", undefined)
    expect(await isPageComplete("en", "home")).toBe(false)
    expect(storePublicGet).toHaveBeenLastCalledWith("/store/storefront-layout", { locale: "en" })
    expect(await isPageComplete("tr", "home")).toBe(true)
  })
})
