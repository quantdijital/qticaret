import type { JSONContent } from "@tiptap/react"

/**
 * The block e-mail's document as the backend keeps it (docs/27 M3,
 * `lib/email-design/schema.ts`): blocks of plain values, never HTML. The
 * server checks everything again and renders it; here are the editor's
 * own moves (add, move, copy, remove) and the rule that a marketing
 * e-mail always ends in its footer, which cannot be removed or moved.
 */

export type Align = "left" | "center"

export type DesignBlock =
  | { kind: "header"; id: string; align: Align }
  | { kind: "heading"; id: string; text: string; level: 1 | 2; align: Align }
  | { kind: "text"; id: string; doc: JSONContent }
  | { kind: "image"; id: string; src: string; alt: string; href: string | null }
  | { kind: "button"; id: string; label: string; href: string; align: Align }
  | { kind: "products"; id: string; product_ids: string[]; columns: 1 | 2 | 3 }
  | {
      kind: "coupon"
      id: string
      promotion_id: string | null
      title: string | null
      note: string | null
    }
  // The shop's own HTML (docs/27): the server cleans it by an allow list, at save and send
  | { kind: "html"; id: string; code: string }
  | { kind: "divider"; id: string }
  | { kind: "spacer"; id: string; size: "s" | "m" | "l" }
  | { kind: "social"; id: string; align: Align }
  | { kind: "footer"; id: string }
  // An order e-mail's own part (docs/27 M3): the order's lines, the tracking; moved, never removed
  | { kind: "system"; id: string; part: string }

export type BlockKind = DesignBlock["kind"]

export interface EmailDesign {
  type: "email"
  version: 1
  blocks: DesignBlock[]
}

export const DESIGN_LIMITS = {
  blocks: 40,
  productsPerBlock: 6,
  products: 12,
  heading: 200,
  label: 60,
  alt: 200,
  couponText: 160,
  /** An HTML block's code, in UTF-8 bytes (the server's `EMAIL_HTML_MAX_BYTES`). */
  htmlBytes: 20 * 1024,
} as const

/** A block "Blok ekle" may add: never the footer or a system block, which the e-mail brings. */
export type AddableKind = Exclude<BlockKind, "footer" | "system">

/** What "Blok ekle" offers, in its order; the footer is never added by hand. */
export const ADDABLE: readonly AddableKind[] = [
  "heading",
  "text",
  "image",
  "button",
  "products",
  "coupon",
  "divider",
  "spacer",
  "social",
  "header",
  "html",
]

/** "Blok ekle"'s list for the shop: the HTML block only while its setting is on. */
export const addableKinds = (allowHtml: boolean): readonly AddableKind[] =>
  allowHtml ? ADDABLE : ADDABLE.filter((kind) => kind !== "html")

export const isDesign = (value: unknown): value is EmailDesign =>
  typeof value === "object" && value !== null && (value as { type?: unknown }).type === "email"

/** A short id the server takes (`[a-z0-9]{4,16}`), unique in the document. */
export function blockId(taken: ReadonlySet<string> = new Set()): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 10).padEnd(8, "0")
    if (!taken.has(id)) {
      return id
    }
  }
}

const idsOf = (design: EmailDesign) => new Set(design.blocks.map((block) => block.id))

const paragraph = (text: string): JSONContent => ({
  type: "doc",
  content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }],
})

/** A new block of a kind, with the values it starts from. */
export function newBlock(kind: AddableKind | "footer", id: string): DesignBlock {
  switch (kind) {
    case "header":
      return { kind, id, align: "center" }
    case "heading":
      return { kind, id, text: "", level: 1, align: "left" }
    case "text":
      return { kind, id, doc: paragraph("") }
    case "image":
      return { kind, id, src: "", alt: "", href: null }
    case "button":
      return { kind, id, label: "", href: "/", align: "center" }
    case "products":
      return { kind, id, product_ids: [], columns: 2 }
    case "coupon":
      return { kind, id, promotion_id: null, title: null, note: null }
    case "html":
      return { kind, id, code: "" }
    case "divider":
    case "footer":
      return { kind, id }
    case "spacer":
      return { kind, id, size: "m" }
    case "social":
      return { kind, id, align: "center" }
  }
}

/** The footer last, exactly once: what the server keeps too. */
export function withFooter(design: EmailDesign): EmailDesign {
  const footer = design.blocks.find((block) => block.kind === "footer")
  const rest = design.blocks.filter((block) => block.kind !== "footer")
  const id = footer && !rest.some((block) => block.id === footer.id) ? footer.id : "footer"
  return { ...design, blocks: [...rest, { kind: "footer", id }] }
}

export const isFixed = (block: DesignBlock): boolean => block.kind === "footer"

/** Never removed or copied: the footer, and an order e-mail's system blocks (which do move). */
export const isLocked = (block: DesignBlock): boolean =>
  block.kind === "footer" || block.kind === "system"

/** The last place a block may move to: above the footer. */
const lastMovable = (design: EmailDesign) =>
  design.blocks.length - (design.blocks.at(-1)?.kind === "footer" ? 2 : 1)

export function insertBlock(design: EmailDesign, kind: BlockKind, at?: number): EmailDesign {
  if (kind === "footer" || kind === "system" || design.blocks.length >= DESIGN_LIMITS.blocks) {
    return design
  }
  const block = newBlock(kind, blockId(idsOf(design)))
  const blocks = [...design.blocks]
  blocks.splice(Math.min(at ?? Infinity, lastMovable(design) + 1), 0, block)
  return { ...design, blocks }
}

export function moveBlock(design: EmailDesign, from: number, to: number): EmailDesign {
  const block = design.blocks[from]
  const target = Math.max(0, Math.min(to, lastMovable(design)))
  if (!block || isFixed(block) || from === target) {
    return design
  }
  const blocks = [...design.blocks]
  blocks.splice(from, 1)
  blocks.splice(target, 0, block)
  return { ...design, blocks }
}

export function duplicateBlock(design: EmailDesign, at: number): EmailDesign {
  const block = design.blocks[at]
  if (!block || isLocked(block) || design.blocks.length >= DESIGN_LIMITS.blocks) {
    return design
  }
  const copy = { ...structuredClone(block), id: blockId(idsOf(design)) }
  const blocks = [...design.blocks]
  blocks.splice(at + 1, 0, copy)
  return { ...design, blocks }
}

export function removeBlock(design: EmailDesign, at: number): EmailDesign {
  const block = design.blocks[at]
  if (!block || isLocked(block)) {
    return design
  }
  return { ...design, blocks: design.blocks.filter((_, index) => index !== at) }
}

export function updateBlock(design: EmailDesign, next: DesignBlock): EmailDesign {
  return {
    ...design,
    blocks: design.blocks.map((block) => (block.id === next.id ? next : block)),
  }
}

const SAYING: ReadonlySet<BlockKind> = new Set([
  "heading",
  "text",
  "image",
  "button",
  "products",
  "coupon",
])

/** Something to say besides the header, lines and footer: what a send needs. */
export const designHasContent = (design: EmailDesign): boolean =>
  design.blocks.some(
    (block) => SAYING.has(block.kind) || (block.kind === "html" && block.code.trim() !== "")
  )

/** The different products the e-mail shows. */
export const designProductCount = (design: EmailDesign): number =>
  new Set(design.blocks.flatMap((block) => (block.kind === "products" ? block.product_ids : [])))
    .size

/** The lines the shop wrote, for the token check and the report's summary. */
export function designLines(design: EmailDesign): { lines: string[]; docs: JSONContent[] } {
  const lines: string[] = []
  const docs: JSONContent[] = []
  for (const block of design.blocks) {
    if (block.kind === "heading") {
      lines.push(block.text)
    } else if (block.kind === "button") {
      lines.push(block.label)
    } else if (block.kind === "image") {
      lines.push(block.alt)
    } else if (block.kind === "coupon") {
      lines.push(block.title ?? "", block.note ?? "")
    } else if (block.kind === "text") {
      docs.push(block.doc)
    }
  }
  return { lines: lines.filter((line) => line !== ""), docs }
}

/** A link the server takes: https, or a path on the shop. */
export const isEmailHref = (href: string): boolean =>
  /^https:\/\/[^\s"<>]+$/i.test(href) || /^\/(?!\/)[^\s\\]*$/.test(href)

/** Why a block cannot be saved yet: an i18n key, or null. */
export function blockProblem(block: DesignBlock): string | null {
  if (block.kind === "heading") {
    return block.text.trim() === "" ? "heading" : null
  }
  if (block.kind === "image") {
    return !block.src ? "imageMissing" : block.alt.trim() === "" ? "altMissing" : null
  }
  if (block.kind === "button") {
    return block.label.trim() === "" ? "label" : !isEmailHref(block.href) ? "link" : null
  }
  if (block.kind === "html") {
    return new TextEncoder().encode(block.code).length > DESIGN_LIMITS.htmlBytes
      ? "htmlTooLarge"
      : null
  }
  return null
}
