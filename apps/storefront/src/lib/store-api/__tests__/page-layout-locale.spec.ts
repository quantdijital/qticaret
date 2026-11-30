import { beforeEach, describe, expect, it, vi } from "vitest"

const core = vi.hoisted(() => ({ storeRequest: vi.fn() }))
const i18n = vi.hoisted(() => ({ requestLocale: vi.fn() }))
const kept = vi.hoisted(() => ({ keys: [] as string[] }))
vi.mock("../core", () => core)
vi.mock("@/lib/i18n/request", () => i18n)
vi.mock("../shared", () => ({
  shared: (key: string, read: () => Promise<unknown>) => {
    kept.keys.push(key)
    return read()
  },
}))
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: () => undefined }),
}))
vi.mock("../../account/session", () => ({
  sessionToken: () => Promise.resolve(null),
  claimsOf: () => ({}),
}))
vi.mock("../../env", () => ({ storefrontEnv: () => ({ NODE_ENV: "test" }) }))

const { previewPageLayout, publishedPageLayout, sessionPage } = await import("../page-layout")

const LAYOUT = { page_id: "cnt_01KABC", sections: [] }

/**
 * docs/24 C8: a content page drawn under /en reads its layout in English
 * (`?locale=en`, the backend's design texts in that language, or null),
 * kept apart from the Turkish answer; a Turkish page reads it as before (K23).
 */
describe("a content page's layout in the request's language", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    kept.keys = []
    core.storeRequest.mockResolvedValue({ data: { page: LAYOUT } })
  })

  it("asks for the English layout under /en, kept under its own key", async () => {
    i18n.requestLocale.mockResolvedValue("en")
    expect(await publishedPageLayout("cnt_01KABC")).toBe(LAYOUT)
    expect(core.storeRequest).toHaveBeenCalledWith(
      "/store/storefront-layout/pages/cnt_01KABC",
      expect.objectContaining({ query: { locale: "en" } })
    )
    expect(kept.keys).toEqual(['/store/storefront-layout/pages/cnt_01KABC?{"locale":"en"}'])
  })

  it("asks for the Turkish layout with no language", async () => {
    i18n.requestLocale.mockResolvedValue("tr")
    expect(await publishedPageLayout("cnt_01KDEF")).toBe(LAYOUT)
    const [, options] = core.storeRequest.mock.calls[0] as [string, Record<string, unknown>]
    expect(options).not.toHaveProperty("query")
    expect(kept.keys).toEqual(["/store/storefront-layout/pages/cnt_01KDEF?{}"])
  })

  it("reads the theme editor's English preview of a page in English, never kept (adr/0089 Ek C5)", async () => {
    i18n.requestLocale.mockResolvedValue("en")
    const link = `sfl_01ABC.to51q5.${"a".repeat(43)}`
    expect(await previewPageLayout(link, "cnt_01KJKL")).toBe(LAYOUT)
    expect(core.storeRequest).toHaveBeenLastCalledWith(
      `/store/storefront-layout/preview/${link}/pages/cnt_01KJKL`,
      expect.objectContaining({ query: { locale: "en" } })
    )
    const session = `sfs_${"0a".repeat(16)}.to51q5.${"b".repeat(43)}`
    core.storeRequest.mockResolvedValue({ data: { page: LAYOUT, entry: { id: "cnt_01KJKL" } } })
    expect((await sessionPage(session, "cnt_01KJKL"))?.page).toBe(LAYOUT)
    expect(core.storeRequest).toHaveBeenLastCalledWith(
      `/store/storefront-layout/session/${session}/pages/cnt_01KJKL`,
      expect.objectContaining({ query: { locale: "en" } })
    )
    expect(kept.keys).toEqual([])
  })

  it("gives null for a page the language has no design of", async () => {
    i18n.requestLocale.mockResolvedValue("en")
    core.storeRequest.mockResolvedValue({ data: { page: null } })
    expect(await publishedPageLayout("cnt_01KGHI")).toBeNull()
  })
})
