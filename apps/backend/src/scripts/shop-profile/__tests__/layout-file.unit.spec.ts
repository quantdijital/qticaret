import { layoutDocument } from "../../../lib/storefront/layout"
import { composeLayout, layoutFileFlags, parseLayoutFile, resolveHrefs } from "../layout-file"
import { parseProfile } from "../profile"

const head = { format: "quant-shop-layout", version: 1 }
const empty = layoutDocument.parse({})

const richText = (id: string) => ({
  id,
  type: "rich_text",
  title: "Başlık",
  body: {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Metin" }] }],
  },
})

describe("parseLayoutFile", () => {
  it("reads a home page and pages by handle, and refuses a page named twice", () => {
    const file = parseLayoutFile({ ...head, home: [richText("acilis1")] })
    expect(file.pages).toEqual([])
    expect(() =>
      parseLayoutFile({
        ...head,
        pages: [
          { handle: "fiyatlar", sections: [] },
          { handle: "fiyatlar", sections: [] },
        ],
      })
    ).toThrow(/named twice/)
    expect(() => parseLayoutFile({ ...head, format: "quant-preset" })).toThrow(/format/)
  })
})

describe("resolveHrefs", () => {
  it("makes every written address a link, keeping the rest as it is", async () => {
    const seen: string[] = []
    const out = await resolveHrefs(
      { links: [{ $href: "/fiyatlar", label: "Fiyatlar" }], title: "x", n: 2 },
      ({ href, label }) => {
        seen.push(href)
        return Promise.resolve({ kind: "url", url: href, label })
      }
    )
    expect(seen).toEqual(["/fiyatlar"])
    expect(out).toEqual({
      links: [{ kind: "url", url: "/fiyatlar", label: "Fiyatlar" }],
      title: "x",
      n: 2,
    })
  })
})

describe("layoutFileFlags", () => {
  it("names the marketing sections' flag once, and nothing for plain sections", () => {
    const plans = { type: "pricing_plans" }
    const table = { type: "compare_table" }
    expect(
      layoutFileFlags(
        parseLayoutFile({ ...head, home: [plans], pages: [{ handle: "a", sections: [table] }] })
      )
    ).toEqual(["storefront.marketing_sections"])
    expect(layoutFileFlags(parseLayoutFile({ ...head, home: [richText("acilis1")] }))).toEqual([])
  })
})

describe("composeLayout", () => {
  const ids = new Map([["hakkimizda", "cnt_01ABC"]])

  it("puts the home page and the named pages into the draft, keeping the other groups", () => {
    const draft = layoutDocument.parse({
      footer: [],
      pages: [{ page_id: "cnt_OTHER", sections: [richText("baskasi1")] }],
    })
    const file = parseLayoutFile({
      ...head,
      home: [richText("acilis1")],
      pages: [{ handle: "hakkimizda", sections: [richText("hakkimiz1")] }],
    })
    const doc = composeLayout(draft, file, ids)
    expect(doc.home.map((each) => each.id)).toEqual(["acilis1"])
    expect(doc.pages.map((page) => page.page_id)).toEqual(["cnt_OTHER", "cnt_01ABC"])
    // Again: the page's entry is replaced, not added twice
    expect(composeLayout(doc, file, ids).pages).toHaveLength(2)
  })

  it("keeps the draft's home page when the file has none", () => {
    const draft = layoutDocument.parse({ home: [richText("eskisi1")] })
    const doc = composeLayout(draft, parseLayoutFile(head), ids)
    expect(doc.home.map((each) => each.id)).toEqual(["eskisi1"])
  })

  it("refuses a page the shop lacks and a section the design's schema refuses", () => {
    const missing = parseLayoutFile({ ...head, pages: [{ handle: "yok", sections: [] }] })
    expect(() => composeLayout(empty, missing, ids)).toThrow(/no page yok/)
    const wrong = parseLayoutFile({ ...head, home: [{ id: "x", type: "rich_text" }] })
    expect(() => composeLayout(empty, wrong, ids)).toThrow(/shop profile: layout home\.0/)
  })
})

describe("parseProfile layout", () => {
  const base = { format: "quant-shop-profile", version: 1 }

  it("takes a layout, its texts by language, and pages without a file", () => {
    const profile = parseProfile({
      ...base,
      layout: "duzen.json",
      layout_texts: { en: "duzen.en.json" },
      pages: [{ handle: "fiyatlar", title: "Fiyatlar" }],
    })
    expect(profile.layout_texts).toEqual({ en: "duzen.en.json" })
    expect(profile.pages[0]?.file).toBeUndefined()
  })

  it("refuses texts in the default language, and texts without a layout", () => {
    expect(() =>
      parseProfile({ ...base, layout: "duzen.json", layout_texts: { tr: "duzen.tr.json" } })
    ).toThrow(/layout_texts/)
    expect(() => parseProfile({ ...base, layout_texts: { en: "duzen.en.json" } })).toThrow(
      /no layout to translate/
    )
  })
})
