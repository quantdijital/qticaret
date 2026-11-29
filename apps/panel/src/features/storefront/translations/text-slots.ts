import { docText } from "@/features/content/doc-text"
import type {
  LayoutTextGroup,
  LayoutTextMap,
  LayoutTextPart,
  LayoutTextSlot,
} from "@/features/storefront/api/layout-texts"
import type { EditorPage } from "@/features/storefront/editor/editor-page"

/** The parts every page draws: the header, the footer and the shared settings. */
const SHELL: readonly LayoutTextGroup[] = ["header", "footer", "settings"]

/** Whether a text is given: words for a line or an address, a written text for a rich one. */
export function isGiven(slot: Pick<LayoutTextSlot, "kind">, value: unknown): boolean {
  if (slot.kind === "doc") {
    return value !== null && typeof value === "object" && docText(value) !== ""
  }
  return typeof value === "string" && value.trim() !== ""
}

/** The Turkish of a text as a line: a rich text's words, cut by the caller. */
export function sourceLine(slot: LayoutTextSlot): string {
  if (slot.kind === "doc") {
    return slot.source && typeof slot.source === "object" ? docText(slot.source) : ""
  }
  return typeof slot.source === "string" ? slot.source : ""
}

/**
 * The parts the page being edited draws, in the design's order: its own
 * sections (a content page's by its id) and the shell every page draws.
 */
export function partsOfPage(
  parts: readonly LayoutTextPart[],
  page: EditorPage,
  contentPage: string | null
): LayoutTextPart[] {
  return parts.filter((part) =>
    SHELL.includes(part.group)
      ? true
      : page === "content"
        ? part.group === "page" && part.page_id === contentPage
        : part.group === page
  )
}

/** The required texts a part still misses in `texts`: the section is not drawn in the language until none. */
export function missingIn(part: LayoutTextPart, texts: LayoutTextMap): number {
  const own = texts[part.key] ?? {}
  return part.slots.filter((slot) => slot.required && !isGiven(slot, own[slot.key])).length
}

/** A record without one key, the rest in its order. */
function without<T>(record: Record<string, T>, drop: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== drop))
}

/** `texts` with one value set (or removed, when blank), the rest as it was. */
export function withText(
  texts: LayoutTextMap,
  part: string,
  slot: LayoutTextSlot,
  value: unknown
): LayoutTextMap {
  // Spread over, a key kept stays in its place: the comparison with the saved texts holds
  const own = isGiven(slot, value)
    ? { ...(texts[part] ?? {}), [slot.key]: value }
    : without(texts[part] ?? {}, slot.key)
  return Object.keys(own).length > 0 ? { ...texts, [part]: own } : without(texts, part)
}
