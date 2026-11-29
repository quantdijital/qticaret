import { contentDoc } from "../../content/doc"
import { docTextSlots, placedText, withDocTexts } from "../doc-text"

/** docs/24 C7: a document's words apart from its structure, and back. */

const DOC = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Bakım" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Bıçağı " },
        { type: "text", text: "kuru", marks: [{ type: "bold" }] },
        { type: "text", text: " tutun, " },
        {
          type: "text",
          text: "rehbere bakın",
          marks: [{ type: "link", attrs: { href: "/blog/bakim" } }],
        },
        { type: "hardBreak" },
        { type: "text", text: "   " },
      ],
    },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Elde yıkayın" }] }],
        },
      ],
    },
    { type: "image", attrs: { src: "https://cdn.example.test/a.jpg", alt: "Şef bıçağı" } },
    { type: "image", attrs: { src: "https://cdn.example.test/b.jpg", alt: "" } },
    { type: "productCard", attrs: { id: "prod_01JABCDEFGHJKMNPQRSTVWXYZ0" } },
  ],
}

describe("docTextSlots", () => {
  it("lists every text node and alt text in order, blank ones left out", () => {
    expect(docTextSlots(DOC).map((slot) => [slot.kind, slot.text])).toEqual([
      ["text", "Bakım"],
      ["text", "Bıçağı "],
      ["text", "kuru"],
      ["text", " tutun, "],
      ["text", "rehbere bakın"],
      ["text", "Elde yıkayın"],
      ["alt", "Şef bıçağı"],
    ])
  })

  it("reads nothing from what is not a document", () => {
    expect(docTextSlots(null)).toEqual([])
    expect(docTextSlots("metin")).toEqual([])
    expect(docTextSlots({ type: "doc", content: "x" })).toEqual([])
  })
})

describe("withDocTexts", () => {
  const english = [
    "Care",
    "Keep the knife",
    "dry",
    "and",
    "see the guide",
    "Wash by hand",
    "Chef knife",
  ]

  it("puts the words back and keeps the structure, marks, links and pictures", () => {
    const translated = withDocTexts(DOC, english)
    const strip = (doc: unknown) =>
      JSON.parse(
        JSON.stringify(doc, (key, value: unknown) =>
          key === "text" || key === "alt" ? "·" : value
        )
      ) as unknown
    // Everything but the words is the source's, node for node
    expect(strip(translated)).toEqual(strip(DOC))
    expect(docTextSlots(translated).map((slot) => slot.text)).toEqual([
      "Care",
      "Keep the knife ",
      "dry",
      " and ",
      "see the guide",
      "Wash by hand",
      "Chef knife",
    ])
    // The source is not touched
    expect(docTextSlots(DOC)[0]?.text).toBe("Bakım")
  })

  it("round-trips: its own words give back the same document, still valid", () => {
    const same = withDocTexts(
      DOC,
      docTextSlots(DOC).map((slot) => slot.text)
    )
    expect(same).toEqual(DOC)
    expect(contentDoc.safeParse(withDocTexts(DOC, english)).success).toBe(true)
  })

  it("refuses a count that does not match its slots", () => {
    expect(() => withDocTexts(DOC, english.slice(1))).toThrow()
  })
})

describe("placedText", () => {
  it("keeps the source's spaces at either end, whatever the translation's", () => {
    expect(placedText(" tutun, ", "and")).toBe(" and ")
    expect(placedText("Bıçağı ", "  Keep the knife")).toBe("Keep the knife ")
  })
})
