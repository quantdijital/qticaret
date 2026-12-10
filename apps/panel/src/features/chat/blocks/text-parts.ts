/**
 * A reply's text as the page draws it: a blank line parts paragraphs, a
 * line starting with "- " is a list item, `**…**` is bold. Nothing else
 * is read: no HTML, no links, no other Markdown; whatever else the text
 * holds shows as the characters it is.
 */

export interface Inline {
  text: string
  bold: boolean
}

export type TextPart =
  { kind: "paragraph"; lines: Inline[][] } | { kind: "list"; items: Inline[][] }

const BOLD = /\*\*([^*\n]+)\*\*/g
const ITEM = /^\s*- +(.*)$/

export function inlineOf(line: string): Inline[] {
  const parts: Inline[] = []
  let at = 0
  for (const match of line.matchAll(BOLD)) {
    if (match.index > at) {
      parts.push({ text: line.slice(at, match.index), bold: false })
    }
    parts.push({ text: match[1] ?? "", bold: true })
    at = match.index + match[0].length
  }
  if (at < line.length) {
    parts.push({ text: line.slice(at), bold: false })
  }
  return parts
}

export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = []
  let open: TextPart | null = null
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd()
    if (line.trim() === "") {
      open = null
      continue
    }
    const item = ITEM.exec(line)
    if (item) {
      if (open?.kind !== "list") {
        open = { kind: "list", items: [] }
        parts.push(open)
      }
      open.items.push(inlineOf(item[1] ?? ""))
      continue
    }
    if (open?.kind !== "paragraph") {
      open = { kind: "paragraph", lines: [] }
      parts.push(open)
    }
    open.lines.push(inlineOf(line))
  }
  return parts
}
