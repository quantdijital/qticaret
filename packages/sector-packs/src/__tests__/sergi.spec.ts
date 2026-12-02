import { storefrontPreset } from "../index"

/**
 * The Sergi look (owner, 2026-12-02): an exhibition catalogue for a small
 * sword collection, data only, made of today's sections, variants and
 * settings. These checks hold the owner's limits for it: light and quiet,
 * no variant twice on the home page, categories as picture tiles, every
 * picture credited, no demo words, no exclamation marks.
 */

const read = () => {
  const preset = storefrontPreset("cutlery", "sergi")
  if (!preset) {
    throw new Error("no sergi preset")
  }
  return preset
}

const home = () => read().layout.home ?? []
const section = (id: string) => home().find((each) => each.id === id)

/** Every string a value holds. */
const strings = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : Array.isArray(value)
      ? value.flatMap(strings)
      : value && typeof value === "object"
        ? Object.values(value).flatMap(strings)
        : []

describe("the sergi preset (cutlery pack)", () => {
  it("reads in the cutlery pack: no menus, no demo, both pictures credited", () => {
    const sergi = read()
    expect(sergi).toMatchObject({
      pack: "cutlery",
      code: "sergi",
      version: 1,
      theme: "atolye",
      name: "Sergi",
      tone: "light",
      family: null,
      menus: null,
      demo: null,
    })
    expect(sergi.description.length).toBeLessThanOrEqual(400)
    expect(sergi.images.map((image) => image.path)).toEqual(
      sergi.credits.map((credit) => credit.file).sort()
    )
    for (const image of sergi.images) {
      expect(image.path).toMatch(/\.webp$/)
      expect(image.bytes).toBeLessThanOrEqual(150_000)
    }
    // The museum's picture: CC0 from the object's own record; the shop's: its owner's
    const museum = sergi.credits.find((each) => each.file === "images/tarih-turk-kilici-met.webp")
    expect(museum?.source).toBe("https://www.metmuseum.org/art/collection/search/33504")
    expect(museum?.license).toMatch(/^CC0 1\.0, The Metropolitan Museum of Art,/)
  })

  it("lays the home page out in its order, each variant once", () => {
    expect(home().map((each) => [each.id, each.type, each["variant"] ?? null])).toEqual([
      ["sergiacilis", "hero", "full_image"],
      ["sergiusta", "rich_text", "with_image"],
      ["tamboy", "products", "featured"],
      ["modeller", "categories", "linked"],
      ["minyaturler", "products", "compact"],
      ["sergisss", "faq", "standard"],
    ])
    expect(read().layout.header?.map((each) => [each.type, each["variant"]])).toEqual([
      ["header_bar", "centered"],
    ])
    expect(read().layout.footer?.map((each) => [each.type, each["variant"]])).toEqual([
      ["footer_bar", "ledger"],
      ["newsletter", "in_footer"],
    ])
  })

  it("opens with the shop's own photograph beside the words, nothing drawn on it", () => {
    expect(section("sergiacilis")).toMatchObject({
      image: { $image: "images/acilis-fatih-kilici.webp" },
      image_side: "end",
      height: "tall",
      align: "start",
      title_style: "stacked",
      ornament: "none",
      accent_mark: "none",
      title_mix: "none",
      show_trust: false,
    })
  })

  it("names the museum's sword where it shows it, never on a product", () => {
    const story = section("sergiusta")
    expect(story).toMatchObject({
      image: { $image: "images/tarih-turk-kilici-met.webp" },
      image_fit: "contain",
      image_width: "narrow",
    })
    expect(strings(story?.["body"]).join(" ")).toContain(
      "The Metropolitan Museum of Art, New York (17.190.2101a, b)"
    )
    const elsewhere = home().filter((each) => each.id !== "sergiusta")
    expect(JSON.stringify(elsewhere)).not.toContain("tarih-turk-kilici-met")
  })

  it("shows the sword models as picture tiles, never chips", () => {
    expect(section("modeller")).toMatchObject({
      image_position: "top",
      frame: "plain",
      columns: 3,
      links: 0,
    })
  })

  it("keeps the theme light and quiet: steel ground, graphite ink, no shadow, serif titles", () => {
    expect(read().theme_settings).toMatchObject({
      colors: { accent: null, background: "steel" },
      typography: { heading: "fraunces", body: "inter", accent: "none" },
      shadow: "none",
      section_title: "serif_accent",
      title_accent: "none",
      product_card: { sale_badge: false, hover_image: false, show_brand: false },
    })
  })

  it("writes as a shop does: no demo words, no exclamation marks", () => {
    const words = strings(home()).join("\n")
    expect(words.toLocaleLowerCase("tr")).not.toMatch(/demo|örnek|deneme|lorem/)
    expect(words).not.toContain("!")
  })
})
