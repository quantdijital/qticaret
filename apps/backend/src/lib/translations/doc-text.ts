/**
 * The words of a rich text document (adr/0019, adr/0055) apart from its
 * structure, for a translation (docs/24 C7): every text node's text and
 * every picture's alt text, in document order, each with where it sits.
 * The structure (blocks, marks, links, pictures, cards) is never sent and
 * never taken back: a translation puts new words into a copy of the same
 * document at the same places, so a link's address, a mark or a picture
 * cannot be added, moved or dropped by whoever wrote the words.
 */

/** Where a text sits: keys and indexes from the document's root. */
export type DocTextPath = readonly (string | number)[]

export interface DocTextSlot {
  path: DocTextPath
  /** The text as stored, spaces at its ends included (they join marked runs). */
  text: string
  kind: "text" | "alt"
}

// Deeper than any document the schema takes (DOC_LIMITS.depth): a walk stops there
const MAX_DEPTH = 64

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function walk(node: unknown, path: (string | number)[], slots: DocTextSlot[], depth: number) {
  if (!isObject(node) || depth > MAX_DEPTH) {
    return
  }
  if (node["type"] === "text" && typeof node["text"] === "string") {
    if (node["text"].trim() !== "") {
      slots.push({ path: [...path, "text"], text: node["text"], kind: "text" })
    }
    return
  }
  const attrs = node["attrs"]
  if (node["type"] === "image" && isObject(attrs) && typeof attrs["alt"] === "string") {
    if (attrs["alt"].trim() !== "") {
      slots.push({ path: [...path, "attrs", "alt"], text: attrs["alt"], kind: "alt" })
    }
  }
  const content = node["content"]
  if (Array.isArray(content)) {
    content.forEach((child, index) => {
      walk(child, [...path, "content", index], slots, depth + 1)
    })
  }
}

/** The document's texts in order; blank ones are left out (nothing to translate). */
export function docTextSlots(doc: unknown): DocTextSlot[] {
  const slots: DocTextSlot[] = []
  walk(doc, [], slots, 0)
  return slots
}

/** A translated text in its source's place: the source's spaces at either end kept. */
export function placedText(source: string, translated: string): string {
  const lead = /^\s*/u.exec(source)?.[0] ?? ""
  const trail = /\s*$/u.exec(source)?.[0] ?? ""
  return `${lead}${translated.trim()}${trail}`
}

function setAt(root: unknown, path: DocTextPath, value: string): void {
  let node: unknown = root
  for (const key of path.slice(0, -1)) {
    node = (node as Record<string | number, unknown>)[key]
  }
  const last = path.at(-1)
  if (last !== undefined) {
    ;(node as Record<string | number, unknown>)[last] = value
  }
}

/**
 * A copy of `doc` with `texts` in its slots' places, one per slot of
 * `docTextSlots(doc)` and in that order; everything else as it was. A
 * count that differs is a programming error: nothing is half filled.
 */
export function withDocTexts<T>(doc: T, texts: readonly string[]): T {
  const slots = docTextSlots(doc)
  if (slots.length !== texts.length) {
    throw new Error(`doc texts: ${String(texts.length)} for ${String(slots.length)} slots`)
  }
  const copy = structuredClone(doc)
  slots.forEach((slot, index) => {
    setAt(copy, slot.path, placedText(slot.text, texts[index] ?? ""))
  })
  return copy
}
