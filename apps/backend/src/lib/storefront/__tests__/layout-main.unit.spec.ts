import { layoutDocument, readStoredLayout } from "../layout"
import { mainSectionsOf, withMainSections } from "../layout-main"
import { MAIN_SECTION_IDS } from "../sections/main"

const ALWAYS = { visible: true, starts_at: null, ends_at: null }
const LEFT = { layout: "left", sticky: true } as const
const bar = { id: "duyuru0001", type: "announcement_bar", lines: ["Kargo bedava"] }
const text = (id: string) => ({ id, type: "help" })
const issues = (doc: Record<string, unknown>) =>
  layoutDocument.safeParse(doc).error?.issues.map((issue) => issue.message) ?? []

describe("the main sections (adr/0049 Ek 2026-11-14 §5, §7)", () => {
  it("reads a design stored without them with their defaults, the header bar from the theme", () => {
    const doc = withMainSections(
      readStoredLayout({ header: [bar], product: [text("metin00001")] }),
      {
        layout: "centered",
        sticky: false,
      }
    )

    expect(doc.header.map((section) => section.type)).toEqual(["announcement_bar", "header_bar"])
    expect(doc.header[1]).toEqual({
      id: MAIN_SECTION_IDS.header_bar,
      type: "header_bar",
      variant: "centered",
      sticky: false,
      menu_images: "submenus",
      search_style: "field",
      tool_labels: "show",
      // A design without a header bar is read into the separate top strip (owner 2026-11-27)
      top_strip: "separate",
      ...ALWAYS,
    })
    expect(doc.footer).toEqual([
      {
        id: MAIN_SECTION_IDS.footer_bar,
        type: "footer_bar",
        variant: "ledger",
        ...ALWAYS,
        // The footer's own settings read in with their defaults (adr/0049 Ek 2026-11-15)
        social: "text",
        payment_badges: [],
        back_to_top: false,
        back_to_top_side: "right",
        back_to_top_shape: "round",
        back_to_top_mobile: true,
      },
    ])
    expect(doc.product.map((section) => section.type)).toEqual(["product_main", "help"])
    expect(doc.category).toEqual([
      {
        id: MAIN_SECTION_IDS.category_main,
        type: "category_main",
        variant: "standard",
        by_variant: {},
        ...ALWAYS,
      },
    ])
  })

  it("maps the theme's left header to today's standard bar", () => {
    const doc = withMainSections(layoutDocument.parse({}), LEFT)
    expect(doc.header[0]).toMatchObject({ variant: "standard", sticky: true })
  })

  it("keeps the main sections a design holds, and reads the same twice", () => {
    const saved = withMainSections(layoutDocument.parse({}), { layout: "left", sticky: false })
    const again = withMainSections(layoutDocument.parse(saved), {
      layout: "centered",
      sticky: true,
    })

    expect(again).toEqual(saved)
    expect(again.header[0]).toMatchObject({ variant: "standard", sticky: false })
  })

  it("fills a stored main section's defaults (no variant, no by_variant)", () => {
    const doc = layoutDocument.parse({
      header: [{ id: "mainheader", type: "header_bar" }],
      category: [{ id: "maincategory", type: "category_main" }],
    })
    expect(doc.header[0]).toEqual({
      id: "mainheader",
      type: "header_bar",
      variant: "standard",
      sticky: true,
      menu_images: "submenus",
      search_style: "field",
      tool_labels: "show",
      ...ALWAYS,
    })
    expect(doc.category[0]).toMatchObject({ variant: "standard", by_variant: {} })
  })

  it("refuses a main section hidden, scheduled, twice, or of a variant off its list", () => {
    const hidden = { id: "mainfooter", type: "footer_bar", visible: false }
    const dated = { id: "mainproduct", type: "product_main", ends_at: "2026-12-01T00:00:00Z" }
    expect(issues({ footer: [hidden] })).toContain("storefront_layout.section_invalid")
    expect(issues({ product: [dated] })).toContain("storefront_layout.section_invalid")
    expect(
      issues({
        product: [
          { id: "mainproduct", type: "product_main" },
          { id: "mainproduct2", type: "product_main" },
        ],
      })
    ).toContain("storefront_layout.section_duplicate")
    expect(
      issues({ header: [{ id: "mainheader", type: "header_bar", variant: "shrinking" }] })
    ).toContain("storefront_layout.section_invalid")
    expect(
      issues({ category: [{ id: "maincategory", type: "category_main", by_variant: { x: {} } }] })
    ).toContain("storefront_layout.section_invalid")
  })

  it("lets a main section take no slot of the product and category pages", () => {
    const twelve = Array.from({ length: 12 }, (_, at) =>
      text(`metin${String(at).padStart(5, "0")}`)
    )
    const main = { id: "mainproduct", type: "product_main" }
    expect(layoutDocument.safeParse({ product: [main, ...twelve] }).success).toBe(true)
    expect(issues({ product: [...twelve, text("metin99999")] })).toContain(
      "storefront_layout.section_invalid"
    )
  })

  it("takes the header bar beside both strips (the header group's limit is 5)", () => {
    const strip = { id: "kayan00001", type: "marquee", items: [{ text: "Kargo bedava" }] }
    const header = [bar, strip, { id: "mainheader", type: "header_bar" }]
    expect(layoutDocument.safeParse({ header }).success).toBe(true)
    expect(issues({ header: [...header, { ...bar, id: "duyuru0002" }] })).toContain(
      "storefront_layout.section_duplicate"
    )
  })

  it("reads a variant taken off the list (or a newer build's) as the default, and a dropped by_variant key", () => {
    const doc = readStoredLayout({
      header: [{ id: "mainheader", type: "header_bar", variant: "shrinking", sticky: false }],
      category: [
        { id: "maincategory", type: "category_main", by_variant: { showcase: { tabs: true } } },
      ],
    })
    // The header bar after the top strip its old drawing had (owner 2026-11-27)
    expect(doc.header.find((section) => section.type === "header_bar")).toMatchObject({
      variant: "standard",
      sticky: false,
    })
    expect(doc.category[0]).toMatchObject({ by_variant: {} })
  })

  it("gives the one-row header's tools only once set, and refuses a step off their list", () => {
    const header = (tools_style?: string) =>
      mainSectionsOf(
        withMainSections(
          layoutDocument.parse({
            header: [{ id: "mainheader", type: "header_bar", variant: "inline", tools_style }],
          }),
          LEFT
        )
      ).header_bar
    expect(header("plain")).toMatchObject({ variant: "inline", tools_style: "plain" })
    expect(header()).not.toHaveProperty("tools_style")
    expect(
      issues({ header: [{ id: "mainheader", type: "header_bar", tools_style: "square" }] })
    ).not.toEqual([])
  })

  it("gives the storefront each main section with its id and variant, a look only when set", () => {
    const doc = withMainSections(
      layoutDocument.parse({
        product: [{ id: "mainproduct", type: "product_main", look: { width: "narrow" } }],
      }),
      LEFT
    )
    const main = mainSectionsOf(doc)
    expect(main.header_bar).toEqual({
      id: "mainheader",
      type: "header_bar",
      variant: "standard",
      sticky: true,
      menu_images: "submenus",
      search_style: "field",
      tool_labels: "show",
    })
    expect(main.footer_bar).toEqual({ id: "mainfooter", type: "footer_bar", variant: "ledger" })
    expect(main.product_main).toMatchObject({ variant: "standard", look: { width: "narrow" } })
    expect(main.category_main).toEqual({
      id: "maincategory",
      type: "category_main",
      variant: "standard",
      by_variant: {},
    })
  })

  it("prints the product gallery's shape only when it is not the square, and refuses one off its list", () => {
    const shaped = (image_ratio: string) =>
      mainSectionsOf(
        withMainSections(
          layoutDocument.parse({
            product: [{ id: "mainproduct", type: "product_main", image_ratio }],
          }),
          LEFT
        )
      ).product_main
    expect(shaped("landscape")).toMatchObject({ image_ratio: "landscape" })
    expect(shaped("portrait")).toMatchObject({ image_ratio: "portrait" })
    expect(shaped("square")).not.toHaveProperty("image_ratio")
    expect(
      layoutDocument.safeParse({
        product: [{ id: "mainproduct", type: "product_main", image_ratio: "wide" }],
      }).success
    ).toBe(false)
  })
  it("prints the gallery's thumbnails' place only when moved to the left, and refuses one off its list", () => {
    const placed = (thumbs_place: string) =>
      mainSectionsOf(
        withMainSections(
          layoutDocument.parse({
            product: [{ id: "mainproduct", type: "product_main", thumbs_place }],
          }),
          LEFT
        )
      ).product_main
    expect(placed("left")).toMatchObject({ thumbs_place: "left" })
    expect(placed("below")).not.toHaveProperty("thumbs_place")
    expect(
      layoutDocument.safeParse({
        product: [{ id: "mainproduct", type: "product_main", thumbs_place: "right" }],
      }).success
    ).toBe(false)
  })
  it("prints the one-row header over the opening only once switched on, and refuses a non-boolean", () => {
    const header = (extra: Record<string, unknown>) =>
      mainSectionsOf(
        withMainSections(
          layoutDocument.parse({
            header: [{ id: "mainheader", type: "header_bar", variant: "inline", ...extra }],
          }),
          LEFT
        )
      ).header_bar
    expect(header({ over_cover: true })).toMatchObject({ variant: "inline", over_cover: true })
    expect(header({})).not.toHaveProperty("over_cover")
    expect(header({ over_cover: false })).not.toHaveProperty("over_cover")
    // docs/24 B-6: the language switcher printed only once switched off
    expect(header({ language_switcher: false })).toMatchObject({ language_switcher: false })
    expect(header({ language_switcher: true })).not.toHaveProperty("language_switcher")
    expect(header({})).not.toHaveProperty("language_switcher")
    const footer = (extra: Record<string, unknown>) =>
      mainSectionsOf(
        withMainSections(
          layoutDocument.parse({
            footer: [{ id: "mainfooter", type: "footer_bar", ...extra }],
          }),
          LEFT
        )
      ).footer_bar
    expect(footer({ language_switcher: false })).toMatchObject({ language_switcher: false })
    expect(footer({})).not.toHaveProperty("language_switcher")
    expect(
      layoutDocument.safeParse({
        footer: [{ id: "mainfooter", type: "footer_bar", language_switcher: "no" }],
      }).success
    ).toBe(false)
    expect(
      layoutDocument.safeParse({
        header: [{ id: "mainheader", type: "header_bar", variant: "inline", over_cover: "yes" }],
      }).success
    ).toBe(false)
  })
})
