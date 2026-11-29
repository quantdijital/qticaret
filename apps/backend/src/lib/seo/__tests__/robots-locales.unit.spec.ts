import { readFileSync } from "node:fs"
import { join } from "node:path"
import { DEFAULT_ROBOTS_TXT } from "../../../modules/platform-settings/sections"
import { robotsTxt } from "../robots"
import { ROBOTS_SYSTEM_PATHS, localeDisallowLines } from "../robots-locales"

const ROUTE_MAP = join(__dirname, "../../../../../../packages/ui/src/routes.ts")

/** The route map's `{ tr, en }` rows, read as text (the backend does not load that package). */
function routeRows(): { tr: string; en: string }[] {
  const source = readFileSync(ROUTE_MAP, "utf8")
  return [...source.matchAll(/\{ tr: "([^"]+)", en: "([^"]+)" \}/g)].map((match) => ({
    tr: match[1] ?? "",
    en: match[2] ?? "",
  }))
}

const render = (template: string, enabled: readonly string[]) =>
  robotsTxt({
    template,
    sitemapUrl: "https://magaza.example.com/sitemap.xml",
    preset: "none",
    indexing: true,
    filterKeys: [],
    localeLines: localeDisallowLines(enabled),
  })

describe("robots.txt per storefront language (docs/24 B-5)", () => {
  it("names each system page in English as the route map does", () => {
    const rows = routeRows()
    expect(rows.length).toBeGreaterThan(10)
    const turkish = ROBOTS_SYSTEM_PATHS["tr"] ?? []
    const english = turkish.map((path) => rows.find((row) => row.tr === path)?.en)
    expect(english).toEqual(ROBOTS_SYSTEM_PATHS["en"])
  })

  it("keeps a Turkish-only shop's robots.txt as it was", () => {
    const before = robotsTxt({
      template: DEFAULT_ROBOTS_TXT,
      sitemapUrl: "https://magaza.example.com/sitemap.xml",
      preset: "none",
      indexing: true,
      filterKeys: [],
    })
    expect(render(DEFAULT_ROBOTS_TXT, [])).toBe(before)
    // The default template's system lines, unchanged since adr/0017 Ek 2026-11-23
    expect(before).toMatch(
      /^User-agent: \*\nDisallow: \/sepet\$\nDisallow: \/sepet\/\nDisallow: \/sepet\?\nDisallow: \/odeme\$\n/
    )
    expect(before).not.toContain("/en/")
    expect(localeDisallowLines([])).toEqual([])
    expect(localeDisallowLines(["tr", "xx"])).toEqual([])
  })

  it("closes the English system pages after the Turkish ones while English is on", () => {
    const text = render(DEFAULT_ROBOTS_TXT, ["en"])
    expect(text).toContain(
      "Disallow: /arama?\nDisallow: /en/cart$\nDisallow: /en/cart/\nDisallow: /en/cart?\n"
    )
    for (const path of ["/en/checkout", "/en/account", "/en/search"]) {
      expect(text).toContain(`Disallow: ${path}$\nDisallow: ${path}/\nDisallow: ${path}?`)
    }
    expect(text.indexOf("/en/search?")).toBeLessThan(text.indexOf("Sitemap:"))
  })

  it("puts them in the `*` group of a template without the filters' place, or a group of their own", () => {
    expect(render("User-agent: *\nDisallow: /sepet\n\nSitemap: {sitemap_url}", ["en"])).toMatch(
      /^User-agent: \*\nDisallow: \/en\/cart\$\n/
    )
    const own = render("User-agent: Googlebot\nDisallow: /x", ["en"])
    expect(own).toContain("Disallow: /x\n\nUser-agent: *\nDisallow: /en/cart$\n")
  })
})
