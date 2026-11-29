import { layoutDocument } from "../layout"
import { SETTINGS_KEY, layoutTextParts } from "../layout-texts"
import { checkedLayoutTexts, prunedLayoutTexts } from "../layout-texts-check"
import { layoutPagesComplete, localizedLayout } from "../layout-texts-localize"

const PAGE = "cnt_01KABOUT0000000000000000"
const stats = (id = "rakamlar01") => ({
  id,
  type: "stats",
  title: "Rakamlarla biz",
  items: [
    { value: "20 yıl", label: "Tecrübe" },
    { value: "10.000+", label: "Mutlu müşteri", text: "Her yıl artıyor" },
  ],
})
const steps = {
  id: "adimlar01",
  type: "steps",
  items: [{ title: "Seçin" }, { title: "Sipariş verin" }, { title: "Teslim alın" }],
}
const bar = { id: "duyuru0001", type: "announcement_bar", lines: ["Kargo bedava"] }

const doc = layoutDocument.parse({
  header: [bar],
  home: [stats(), steps],
  pages: [{ page_id: PAGE, sections: [stats("rakamlar02")] }],
  settings: { trust_badges: [{ icon: "truck", title: "Hızlı kargo", text: null }] },
})

const english = {
  rakamlar01: {
    title: "Our numbers",
    "items.0.value": "20 years",
    "items.0.label": "Experience",
    "items.1.value": "10,000+",
    "items.1.label": "Happy customers",
  },
  duyuru0001: { "lines.0": "Free shipping" },
  [SETTINGS_KEY]: { "trust_badges.0.title": "Fast delivery" },
}

describe("the design's texts by language (adr/0089 Ek C5)", () => {
  it("finds the sections' texts from their schemas, not the structure around them", () => {
    const part = layoutTextParts(doc).find((each) => each.key === "rakamlar01")
    expect(part?.slots.map((slot) => [slot.path.join("."), slot.required])).toEqual([
      ["title", false],
      ["items.0.value", true],
      ["items.0.label", true],
      ["items.1.value", true],
      ["items.1.label", true],
      ["items.1.text", false],
    ])
    const settings = layoutTextParts(doc).find((each) => each.key === SETTINGS_KEY)
    expect(settings?.slots.map((slot) => slot.path.join("."))).toEqual(["trust_badges.0.title"])
  })

  it("puts the language's texts in place and leaves out a missing optional one", () => {
    const { document } = localizedLayout(doc, english)
    expect(document.home[0]).toMatchObject({
      title: "Our numbers",
      items: [
        { value: "20 years", label: "Experience", text: null },
        { value: "10,000+", label: "Happy customers", text: null },
      ],
    })
    expect(document.header[0]).toMatchObject({ lines: ["Free shipping"] })
    expect(document.settings.trust_badges?.[0]).toMatchObject({ title: "Fast delivery" })
  })

  it("leaves out a section lacking a required text, never with the source's words", () => {
    const { document, reports } = localizedLayout(doc, english)
    expect(document.home.map((section) => section.id)).toEqual(["rakamlar01"])
    expect(document.pages[0]?.sections).toEqual([])
    expect(reports.find((report) => report.key === "adimlar01")).toMatchObject({
      required: 3,
      translated: 0,
      missing: ["items.0.title", "items.1.title", "items.2.title"],
      complete: false,
    })
    const words = JSON.stringify(document)
    for (const turkish of ["Rakamlarla", "Tecrübe", "Seçin", "Kargo bedava", "Hızlı kargo"]) {
      expect(words).not.toContain(turkish)
    }
  })

  it("drops a trust badge lacking its title rather than the shared settings", () => {
    const { document } = localizedLayout(doc, { ...english, [SETTINGS_KEY]: {} })
    expect(document.settings.trust_badges).toEqual([])
  })

  it("says which pages are whole in the language", () => {
    const none = layoutPagesComplete(localizedLayout(doc, {}).reports)
    expect(none).toEqual({
      shell: false,
      home: false,
      product: true,
      category: true,
      pages: { [PAGE]: false },
    })
    const all = {
      ...english,
      adimlar01: { "items.0.title": "Pick", "items.1.title": "Order", "items.2.title": "Receive" },
    }
    expect(layoutPagesComplete(localizedLayout(doc, all).reports)).toMatchObject({
      shell: true,
      home: true,
      pages: { [PAGE]: false },
    })
  })

  it("checks a language's texts with the source's own schema and drops unknown ones", () => {
    expect(
      checkedLayoutTexts(doc, {
        rakamlar01: { title: "  Our numbers  ", "items.0.label": "", nope: "x" },
        gone000001: { title: "Gone" },
      })
    ).toEqual({ rakamlar01: { title: "Our numbers" } })
    expect(() => checkedLayoutTexts(doc, { rakamlar01: { title: "x".repeat(61) } })).toThrow(
      "storefront_layout.text_invalid"
    )
    expect(() => checkedLayoutTexts(doc, { duyuru0001: { "lines.0": "Hi {nope_token}" } })).toThrow(
      "storefront_layout.token_unknown"
    )
  })

  it("prunes what a publication no longer has", () => {
    expect(prunedLayoutTexts(doc, { ...english, gone000001: { title: "Gone" } })).toEqual(english)
  })

  it("drops at publication a saved text its slot no longer takes", () => {
    const stale = {
      rakamlar01: {
        title: "x".repeat(61),
        "items.0.label": { type: "doc", content: [] },
        "items.1.label": "Happy customers",
      },
      duyuru0001: { "lines.0": "Hi {nope_token}" },
    }
    expect(prunedLayoutTexts(doc, stale)).toEqual({
      rakamlar01: { "items.1.label": "Happy customers" },
    })
  })
})
