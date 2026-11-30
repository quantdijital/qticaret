import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  DRAWN_IN_LANGUAGE,
  SITE_PAGES,
  SITE_PAGE_PATHS,
  enabledLanguages,
  gatedLanguagesOf,
  isDrawnIn,
  isOpenInLanguage,
  isSitePageWhole,
} from "../locale-gate"
import { storefrontPathIn } from "../locales"

const ROOT = join(__dirname, "../../../../../..")
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")

const DRAWN = { en: ["product", "home"] }

describe("the index gate (docs/24 C8)", () => {
  // The four conditions, each alone failing; Turkish is never gated
  it.each([
    [{ enabled: ["en"], hasPath: true, complete: true }, true],
    [{ enabled: [], hasPath: true, complete: true }, false],
    [{ enabled: undefined, hasPath: true, complete: true }, false],
    [{ enabled: ["en"], hasPath: false, complete: true }, false],
    [{ enabled: ["en"], hasPath: true, complete: false }, false],
    [{ enabled: ["en"], hasPath: false, complete: false }, false],
  ])("product in English %j → %s", (input, open) => {
    expect(isOpenInLanguage({ locale: "en", kind: "product", drawn: DRAWN, ...input })).toBe(open)
  })

  it("keeps a kind the storefront does not draw in the language closed, whole or not", () => {
    expect(
      isOpenInLanguage({
        locale: "en",
        kind: "post",
        enabled: ["en"],
        hasPath: true,
        complete: true,
        drawn: DRAWN,
      })
    ).toBe(false)
  })

  it("never gates a Turkish page", () => {
    expect(
      isOpenInLanguage({
        locale: "tr",
        kind: "product",
        enabled: [],
        hasPath: false,
        complete: false,
      })
    ).toBe(true)
    expect(isDrawnIn("tr", "anything")).toBe(true)
  })

  it("draws records, content pages and the blog index in English; its other pages stay closed (K22)", () => {
    expect(DRAWN_IN_LANGUAGE).toEqual({
      en: [
        "product",
        "product_category",
        "product_collection",
        "brand",
        "landing",
        "post",
        "post_category",
        "post_tag",
        "post_author",
        "blog",
        "page",
      ],
    })
    expect(
      isOpenInLanguage({
        locale: "en",
        kind: "product",
        enabled: ["en"],
        hasPath: true,
        complete: true,
      })
    ).toBe(true)
    expect(isDrawnIn("en", "blog")).toBe(true)
    expect(isDrawnIn("en", "page")).toBe(true)
    for (const kind of SITE_PAGES.filter((page) => page !== "blog")) {
      expect(
        isOpenInLanguage({ locale: "en", kind, enabled: ["en"], hasPath: true, complete: true })
      ).toBe(false)
    }
  })

  it("keeps the turned-on languages it knows, once, Turkish aside", () => {
    expect(enabledLanguages(["en", "en", "tr", "de-XX"])).toEqual(["en"])
    expect(gatedLanguagesOf(["en"], "product", DRAWN)).toEqual(["en"])
    expect(gatedLanguagesOf(["en"], "brand", DRAWN)).toEqual([])
    expect(gatedLanguagesOf([], "product", DRAWN)).toEqual([])
  })

  it("holds the drawn kinds equal to @qticaret/types' LOCALIZED_PAGE_KINDS", () => {
    const source = read("packages/types/src/locale.ts")
    const block = /LOCALIZED_PAGE_KINDS[^=]*=\s*\{([^}]*)\}/.exec(source)?.[1] ?? ""
    const rows: Record<string, string[]> = Object.fromEntries(
      [...block.matchAll(/(\w+):\s*\[([^\]]*)\]/g)].map((match): [string, string[]] => [
        match[1] ?? "",
        [...(match[2] ?? "").matchAll(/"([^"]+)"/g)].map((item) => item[1] ?? ""),
      ])
    )
    expect(Object.keys(rows).length).toBeGreaterThan(0)
    expect(rows).toEqual(DRAWN_IN_LANGUAGE)
  })
})

describe("the storefront's own pages (docs/24 C8)", () => {
  it("names each page in each language as the route map does", () => {
    const routes = read("packages/ui/src/routes.ts")
    for (const page of SITE_PAGES) {
      const row = new RegExp(`\\n\\s*${page}: \\{ tr: "([^"]+)", en: "([^"]+)" \\}`).exec(routes)
      expect(row).not.toBeNull()
      expect(SITE_PAGE_PATHS[page]["tr"]).toBe(row?.[1])
      expect(storefrontPathIn("en", SITE_PAGE_PATHS[page]["en"] ?? "")).toBe(row?.[2])
    }
  })

  it("is whole when the frame is, and the home page also when its own sections are", () => {
    expect(isSitePageWhole({ shell: true, home: false }, "shop")).toBe(true)
    expect(isSitePageWhole({ shell: true, home: false }, "home")).toBe(false)
    expect(isSitePageWhole({ shell: true, home: true }, "home")).toBe(true)
    expect(isSitePageWhole({ shell: false, home: true }, "home")).toBe(false)
    expect(isSitePageWhole(null, "blog")).toBe(false)
  })
})
