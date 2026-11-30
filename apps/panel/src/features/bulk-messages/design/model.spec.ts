import { describe, expect, it } from "vitest"
import {
  DESIGN_LIMITS,
  blockProblem,
  designHasContent,
  duplicateBlock,
  insertBlock,
  moveBlock,
  isLocked,
  removeBlock,
  withFooter,
} from "./model"
import type { DesignBlock, EmailDesign } from "./model"

const design = (blocks: DesignBlock[]): EmailDesign => ({ type: "email", version: 1, blocks })

const base = design([
  { kind: "header", id: "head1", align: "center" },
  { kind: "heading", id: "ttl1", text: "Merhaba", level: 1, align: "left" },
  { kind: "divider", id: "div1" },
  { kind: "footer", id: "footer" },
])

const kinds = (doc: EmailDesign) => doc.blocks.map((block) => block.kind)

describe("the block e-mail's moves (docs/27 M3)", () => {
  it("adds a block where asked, never under the footer", () => {
    expect(kinds(insertBlock(base, "button", 1))).toEqual([
      "header",
      "button",
      "heading",
      "divider",
      "footer",
    ])
    expect(kinds(insertBlock(base, "spacer"))).toEqual([
      "header",
      "heading",
      "divider",
      "spacer",
      "footer",
    ])
    expect(insertBlock(base, "footer")).toBe(base)
  })

  it("gives every new block an id of its own", () => {
    const next = insertBlock(insertBlock(base, "text"), "text")
    expect(new Set(next.blocks.map((block) => block.id)).size).toBe(next.blocks.length)
    next.blocks.forEach((block) => {
      expect(block.id).toMatch(/^[a-z0-9]{4,16}$/)
    })
  })

  it("stops at the block limit", () => {
    let doc = base
    for (let at = 0; at < DESIGN_LIMITS.blocks + 5; at += 1) {
      doc = insertBlock(doc, "divider")
    }
    expect(doc.blocks).toHaveLength(DESIGN_LIMITS.blocks)
    expect(duplicateBlock(doc, 1)).toBe(doc)
  })

  it("moves a block up and down, but never past the footer nor the footer itself", () => {
    expect(kinds(moveBlock(base, 2, 0))).toEqual(["divider", "header", "heading", "footer"])
    expect(kinds(moveBlock(base, 0, 9))).toEqual(["heading", "divider", "header", "footer"])
    expect(moveBlock(base, 3, 0)).toBe(base)
    expect(moveBlock(base, 1, 1)).toBe(base)
  })

  it("copies a block under itself with a new id", () => {
    const next = duplicateBlock(base, 1)
    expect(kinds(next)).toEqual(["header", "heading", "heading", "divider", "footer"])
    expect(next.blocks[2]).toMatchObject({ text: "Merhaba" })
    expect(next.blocks[2]?.id).not.toBe("ttl1")
    expect(duplicateBlock(base, 3)).toBe(base)
  })

  it("deletes a block but never the footer", () => {
    expect(kinds(removeBlock(base, 2))).toEqual(["header", "heading", "footer"])
    expect(removeBlock(base, 3)).toBe(base)
  })

  it("keeps the footer last and once", () => {
    const loose = design([
      { kind: "footer", id: "footer" },
      { kind: "divider", id: "div1" },
      { kind: "footer", id: "foot2" },
    ])
    expect(kinds(withFooter(loose))).toEqual(["divider", "footer"])
    expect(kinds(withFooter(design([{ kind: "divider", id: "div1" }])))).toEqual([
      "divider",
      "footer",
    ])
  })

  it("tells an unfinished block and a document of structure alone", () => {
    expect(blockProblem({ kind: "heading", id: "a1", text: " ", level: 1, align: "left" })).toBe(
      "heading"
    )
    expect(
      blockProblem({
        kind: "button",
        id: "b1",
        label: "Git",
        href: "javascript:x",
        align: "center",
      })
    ).toBe("link")
    expect(
      blockProblem({
        kind: "image",
        id: "i1",
        src: "https://cdn.example/a.jpg",
        alt: "",
        href: null,
      })
    ).toBe("altMissing")
    expect(designHasContent(design([{ kind: "header", id: "h1", align: "center" }]))).toBe(false)
    expect(designHasContent(base)).toBe(true)
  })
})

describe("an order e-mail's system blocks (docs/27 M3)", () => {
  const order = design([
    { kind: "header", id: "head1", align: "center" },
    { kind: "system", id: "smessage", part: "message" },
    { kind: "system", id: "sordersummary", part: "order_summary" },
    { kind: "text", id: "txt1", doc: { type: "doc", content: [] } },
    { kind: "footer", id: "footer" },
  ])

  it("moves a system block but never removes or copies it", () => {
    expect(order.blocks.map(isLocked)).toEqual([false, true, true, false, true])
    expect(removeBlock(order, 1)).toBe(order)
    expect(duplicateBlock(order, 2)).toBe(order)
    expect(kinds(moveBlock(order, 2, 3))).toEqual(["header", "system", "text", "system", "footer"])
    expect(moveBlock(order, 2, 3).blocks[3]).toEqual(order.blocks[2])
  })

  it("never adds a system block from the menu", () => {
    expect(insertBlock(order, "system")).toBe(order)
  })
})
