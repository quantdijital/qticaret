import { readFileSync, statSync } from "node:fs"
import path from "node:path"
import { layoutDocument } from "../../../lib/storefront/layout"
import { checkedLayoutTexts } from "../../../lib/storefront/layout-texts-check"
import { themeSection } from "../../../modules/platform-settings/sections/theme"
import {
  composeLayout,
  layoutFileFlags,
  parseLayoutFile,
  resolveHrefs,
  resolveImages,
} from "../layout-file"
import type { LayoutFile } from "../layout-file"
import { parseProfile } from "../profile"

/**
 * Our own sales site's profile (docs/gecis/qticaret-site/profil): its
 * design must stay one the design's schema takes, its English texts all
 * kept, its links pointing at its own pages, so a broken edit fails here
 * rather than on loading.
 */
const DIR = path.resolve(__dirname, "../../../../../../docs/gecis/qticaret-site/profil")
const read = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(DIR, name), "utf8")) as unknown

const profile = parseProfile(read("profil.json"))
const file = parseLayoutFile(read(profile.layout ?? "duzen.json"))
const pageIds = new Map(
  profile.pages.map((page, index) => [page.handle, `cnt_SITE${String(index)}`])
)
// The storefront's own pages a link may name besides the profile's
const SYSTEM = new Set(["/", "/blog", "/magaza"])

async function composed() {
  const hrefs: string[] = []
  const pictures: string[] = []
  const linked = await resolveHrefs(file, ({ href, label }) => {
    hrefs.push(href)
    return Promise.resolve({ kind: "url", url: href, label })
  })
  const resolved = (await resolveImages(linked, ({ file: picture, alt }) => {
    pictures.push(picture)
    return Promise.resolve({ url: `https://cdn.example.com/${picture}`, alt })
  })) as LayoutFile
  const shopTheme = themeSection.defaults as unknown as Record<string, unknown>
  return {
    hrefs,
    pictures,
    doc: composeLayout(layoutDocument.parse({}), resolved, pageIds, shopTheme),
  }
}

describe("the sales site's profile", () => {
  it("is a design the design's schema takes, every page one the profile makes", async () => {
    const { doc } = await composed()
    expect(doc.home.length).toBeGreaterThan(0)
    expect(doc.pages).toHaveLength(file.pages.length)
  })

  it("links only to its own pages and the storefront's", async () => {
    const { hrefs } = await composed()
    const own = new Set(profile.pages.map((page) => `/${page.handle}`))
    const menuHrefs = profile.menus.flatMap((menu) => menu.items.map((item) => item.href))
    for (const href of [...hrefs, ...menuHrefs]) {
      expect(own.has(href) || SYSTEM.has(href)).toBe(true)
    }
  })

  it("shows its own pictures, each a light file in its folder with an alt text, and sets its theme", async () => {
    const { pictures, doc } = await composed()
    expect(pictures.length).toBeGreaterThan(0)
    for (const picture of pictures) {
      expect(picture).toMatch(/^gorseller\/[a-z0-9-]+\.webp$/)
      expect(statSync(path.join(DIR, picture)).size).toBeLessThanOrEqual(400 * 1024)
    }
    const images = JSON.stringify(doc.home).match(/"image":\{"url":"[^"]+","alt":[^}]+\}/g) ?? []
    expect(images.every((each) => !each.includes('"alt":null'))).toBe(true)
    expect(doc.settings.theme?.motion).toBe("lively")
  })

  it("keeps every English text it gives", async () => {
    const { doc } = await composed()
    const en = read(profile.layout_texts["en"] ?? "duzen.en.json")
    expect(checkedLayoutTexts(doc, en)).toEqual(en)
  })

  it("quotes no customer until real ones exist, and turns on the marketing sections", () => {
    const types = [...(file.home ?? []), ...file.pages.flatMap((page) => page.sections)].map(
      (section) => section["type"]
    )
    expect(types).not.toContain("quotes")
    expect(layoutFileFlags(file)).toEqual(["storefront.marketing_sections"])
  })
})
