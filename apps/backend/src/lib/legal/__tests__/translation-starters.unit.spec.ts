import type { Block, ContentDoc } from "../../content"
import {
  LEGAL_KINDS,
  ORDER_KINDS,
  PERSONAL_LINES_TOKEN,
  checkLegalDoc,
  hasStarterNote,
  starterOf,
  translationStarterOf,
  withPersonalLines,
  withoutStarterNote,
} from ".."

const textOf = (body: ContentDoc) => JSON.stringify(body)

function englishBody(kind: "pre_information" | "distance_sales"): ContentDoc {
  const starter = translationStarterOf(kind, "en")
  if (!starter) {
    throw new Error(`no English starter for ${kind}`)
  }
  return starter.body
}

/** docs/24 E1: the English DRAFT starters of the order contracts. */
describe("the English legal starters", () => {
  it.each([...ORDER_KINDS])("exist for %s, a draft marked for a lawyer's review", (kind) => {
    const starter = translationStarterOf(kind, "en")

    expect(starter).not.toBeNull()
    const body = starter?.body ?? { type: "doc", content: [] }
    expect(hasStarterNote(body)).toBe(true)
    expect(textOf(body)).toContain("DRAFT")
    expect(textOf(body)).toContain("reviewed by your lawyer")
    // The Turkish text is given beside it
    expect(textOf(body)).toContain("Turkish text of this document")
    // Every token is one the kind fills
    expect(checkLegalDoc(body, kind)).toEqual({ unknownTokens: [], isMalformed: false, broken: [] })
  })

  it("lose their note when approved, and only it", () => {
    const body = englishBody("pre_information")
    const approved = withoutStarterNote(body)

    expect(hasStarterNote(approved)).toBe(false)
    expect(approved.content).toHaveLength(body.content.length - 1)
    expect(textOf(approved)).not.toContain("DRAFT")
  })

  it("exist for no other kind and no other language", () => {
    for (const kind of LEGAL_KINDS.filter((each) => !ORDER_KINDS.has(each))) {
      expect(translationStarterOf(kind, "en")).toBeNull()
    }
    expect(translationStarterOf("pre_information", "de")).toBeNull()
    expect(translationStarterOf("pre_information", "tr")).toBeNull()
    expect(translationStarterOf("pre_information", "__proto__")).toBeNull()
  })

  it("leave the Turkish starters as they were", () => {
    for (const kind of LEGAL_KINDS) {
      expect(textOf(starterOf(kind).body)).not.toContain("starting draft translation")
    }
  })

  it("take the personal lines at the end of their withdrawal section", () => {
    const body = englishBody("distance_sales")
    const lines: Block[] = [{ type: "paragraph", content: [{ type: "text", text: "x" }] }]
    const placed = withPersonalLines(body, { [PERSONAL_LINES_TOKEN]: lines })
    const at = placed.content.findIndex((block) =>
      textOf({ type: "doc", content: [block] }).includes(`{${PERSONAL_LINES_TOKEN}}`)
    )
    const heading = (block: Block | undefined) =>
      block?.type === "heading" ? textOf({ type: "doc", content: [block] }) : ""

    // Right after the withdrawal section, before the next section's heading
    expect(heading(placed.content[at + 1])).toContain("Defective Products")
  })
})
