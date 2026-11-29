import { ValidationError } from "../errors"
import { isFilled } from "../translations/completeness"
import { slotKey } from "../translations/slots"
import type { TextSlot } from "../translations/slots"
import type { LayoutDocument } from "./layout"
import { layoutTextParts } from "./layout-texts"
import type { LayoutTextMap } from "./layout-texts"

/**
 * A language's texts as the theme editor sends them (adr/0089 Ek C5),
 * checked against the design they translate: only texts the source has,
 * each by the source's own schema (length, clean text, the shop's
 * `{belirteç}`s, a rich text's allowlist); a rich text's pictures are the
 * source's (the design is one), only its words differ. An empty value
 * clears the text; a text the design no longer has is dropped.
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The image addresses in a rich text document. */
function docImages(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    node.forEach((child) => docImages(child, out))
  } else if (isRecord(node)) {
    const attrs = node["attrs"]
    if (node["type"] === "image" && isRecord(attrs) && typeof attrs["src"] === "string") {
      out.add(attrs["src"])
    }
    docImages(node["content"], out)
  }
  return out
}

function checkedValue(slot: TextSlot, value: unknown, field: string): unknown {
  const parsed = slot.schema.safeParse(value)
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message
    throw new ValidationError(
      message && /^[a-z_]+\.[a-z_]+$/.test(message) ? message : "storefront_layout.text_invalid",
      {
        field,
      }
    )
  }
  if (slot.kind === "doc") {
    const own = docImages(slot.source)
    if ([...docImages(parsed.data)].some((src) => !own.has(src))) {
      throw new ValidationError("storefront_layout.image_invalid", { field })
    }
  }
  return parsed.data
}

/** The texts kept, checked; throws a `ValidationError` naming the first wrong one. */
export function checkedLayoutTexts(doc: LayoutDocument, input: unknown): LayoutTextMap {
  if (!isRecord(input)) {
    throw new ValidationError("storefront_layout.text_invalid", { field: "texts" })
  }
  const out: LayoutTextMap = {}
  for (const part of layoutTextParts(doc)) {
    const given = input[part.key]
    if (!isRecord(given)) continue
    const kept: Record<string, unknown> = {}
    for (const slot of part.slots) {
      const key = slotKey(slot.path)
      const value = given[key]
      if (!isFilled(value)) continue
      kept[key] = checkedValue(slot, value, `texts.${part.key}.${key}`)
    }
    if (Object.keys(kept).length > 0) {
      out[part.key] = kept
    }
  }
  return out
}

/**
 * `texts` without what `doc` no longer takes: a publication keeps only its
 * own sections' texts, each checked again against the slot as it is now
 * (a section's items may have changed type or order since the text was
 * saved); a value its slot no longer takes is dropped, not published.
 */
export function prunedLayoutTexts(
  doc: LayoutDocument,
  texts: LayoutTextMap | null | undefined
): LayoutTextMap {
  const out: LayoutTextMap = {}
  for (const part of layoutTextParts(doc)) {
    const own = texts?.[part.key]
    if (!own) continue
    const kept: Record<string, unknown> = {}
    for (const slot of part.slots) {
      const key = slotKey(slot.path)
      if (!isFilled(own[key])) continue
      try {
        kept[key] = checkedValue(slot, own[key], `texts.${part.key}.${key}`)
      } catch {
        // Left out: the section shows as incomplete in the language until it is written again
      }
    }
    if (Object.keys(kept).length > 0) {
      out[part.key] = kept
    }
  }
  return out
}
