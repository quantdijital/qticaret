import { isFilled } from "../translations/completeness"
import { slotKey, withValueAt } from "../translations/slots"
import type { SlotPath, TextSlot } from "../translations/slots"
import type { LayoutDocument } from "./layout"
import { SETTINGS_KEY, layoutTextParts } from "./layout-texts"
import type { LayoutTextGroup, LayoutTextMap, LayoutTextPart } from "./layout-texts"

/**
 * The design in a language (adr/0089 Ek C5, docs/24 K10, K22): each text
 * the language gives in place of the source's; an optional one it lacks
 * left out (never the source's); a section lacking a required one left
 * out whole, and a main section's or the settings' item (a footer block,
 * a trust badge) lacking one left out alone. Nothing of the default
 * language's words stays in it.
 */

/** How far one part of the design is translated. */
export interface LayoutTextReport {
  key: string
  group: LayoutTextGroup
  page_id: string | null
  type: string | null
  /** Texts the source has, required or not. */
  texts: number
  /** Required texts the source has. */
  required: number
  /** Of those, the ones the language gives. */
  translated: number
  /** Texts of any kind the language gives. */
  given: number
  /** Required texts still missing, by path. */
  missing: string[]
  complete: boolean
}

const reportOf = (part: LayoutTextPart, texts: Record<string, unknown>): LayoutTextReport => {
  const required = part.slots.filter((slot) => slot.required)
  const missing = required.filter((slot) => !isFilled(texts[slotKey(slot.path)]))
  return {
    key: part.key,
    group: part.group,
    page_id: part.page_id,
    type: part.type,
    texts: part.slots.length,
    required: required.length,
    translated: required.length - missing.length,
    given: part.slots.filter((slot) => isFilled(texts[slotKey(slot.path)])).length,
    missing: missing.map((slot) => slotKey(slot.path)),
    complete: missing.length === 0,
  }
}

/** Each part's completeness in a language, in the document's order. */
export const layoutTextReports = (
  doc: LayoutDocument,
  texts: LayoutTextMap | null | undefined
): LayoutTextReport[] => layoutTextParts(doc).map((part) => reportOf(part, texts?.[part.key] ?? {}))

/** The path up to the innermost list item holding `path`; null when no list holds it. */
function itemOf(path: SlotPath): SlotPath | null {
  for (let index = path.length - 1; index >= 0; index -= 1) {
    if (typeof path[index] === "number") {
      return path.slice(0, index + 1)
    }
  }
  return null
}

/** `value` without the list item at `path`. */
function withoutItem(value: unknown, path: SlotPath): unknown {
  const parent = path.slice(0, -1)
  const index = path[path.length - 1] as number
  let list: unknown = value
  for (const step of parent) {
    list = (list as Record<string | number, unknown> | undefined)?.[step]
  }
  if (!Array.isArray(list)) {
    return value
  }
  return withValueAt(
    value,
    parent,
    list.filter((_, at) => at !== index)
  )
}

const comparePaths = (a: SlotPath, b: SlotPath): number => {
  for (let at = 0; at < Math.min(a.length, b.length); at += 1) {
    const [x, y] = [a[at], b[at]]
    if (x !== y) {
      return typeof x === "number" && typeof y === "number" ? x - y : String(x) < String(y) ? -1 : 1
    }
  }
  return a.length - b.length
}

/** A part with the language's texts in place, its items lacking a required one removed. */
function localizedPart(value: unknown, slots: readonly TextSlot[], texts: Record<string, unknown>) {
  let next = value
  const dropped: SlotPath[] = []
  for (const slot of slots) {
    const given = texts[slotKey(slot.path)]
    if (isFilled(given)) {
      next = withValueAt(next, slot.path, given)
    } else if (slot.required) {
      dropped.push(itemOf(slot.path) ?? slot.path)
    } else {
      next = withValueAt(next, slot.path, slot.absent === "null" ? null : undefined)
    }
  }
  // Deepest and last first, so an earlier item's index still holds; one inside a dropped one goes with it
  const items = [...new Set(dropped.map((path) => JSON.stringify(path)))]
    .map((key) => JSON.parse(key) as SlotPath)
    .sort((a, b) => comparePaths(b, a))
  for (const path of items) {
    const inside = items.some(
      (other) =>
        other.length < path.length && comparePaths(other, path.slice(0, other.length)) === 0
    )
    if (inside) continue
    next =
      typeof path[path.length - 1] === "number"
        ? withoutItem(next, path)
        : withValueAt(next, path, null)
  }
  return next
}

/**
 * Section types whose words are all they draw (every text optional): left
 * without any of them in a language they would be an empty box, so a part
 * of one with texts in the source and none given is left out whole.
 */
export const WORDS_ONLY_TYPES: ReadonlySet<string> = new Set(["help"])

/** The design in a language and each part's completeness in it. */
export function localizedLayout(
  doc: LayoutDocument,
  texts: LayoutTextMap | null | undefined
): { document: LayoutDocument; reports: LayoutTextReport[] } {
  const parts = layoutTextParts(doc)
  const byKey = new Map(parts.map((part) => [part.key, part]))
  const reports = parts.map((part) => reportOf(part, texts?.[part.key] ?? {}))
  const complete = new Map(reports.map((report) => [report.key, report.complete]))
  const wordless = new Set(
    reports
      .filter((report) => report.texts > 0 && report.given === 0)
      .filter((report) => report.type !== null && WORDS_ONLY_TYPES.has(report.type))
      .map((report) => report.key)
  )
  const kept = <T extends { id: string }>(sections: readonly T[]): T[] =>
    sections.flatMap((section) => {
      const part = byKey.get(section.id)
      if (!part) return [section]
      if ((!complete.get(section.id) || wordless.has(section.id)) && !part.whole) return []
      return [localizedPart(section, part.slots, texts?.[section.id] ?? {}) as T]
    })
  const settingsPart = byKey.get(SETTINGS_KEY)
  return {
    document: {
      ...doc,
      header: kept(doc.header),
      home: kept(doc.home),
      footer: kept(doc.footer),
      product: kept(doc.product),
      category: kept(doc.category),
      pages: doc.pages.map((page) => ({ ...page, sections: kept(page.sections) })),
      settings: settingsPart
        ? (localizedPart(
            doc.settings,
            settingsPart.slots,
            texts?.[SETTINGS_KEY] ?? {}
          ) as LayoutDocument["settings"])
        : doc.settings,
    },
    reports,
  }
}

/** Which pages of the design are whole in a language (the C8 index gate reads it). */
export interface LayoutPagesComplete {
  /** The header, the footer and the shared settings: drawn on every page. */
  shell: boolean
  home: boolean
  product: boolean
  category: boolean
  /** Content pages with sections of their own, by page id. */
  pages: Record<string, boolean>
}

/**
 * A page is whole when every part it draws has its required texts and,
 * where it has texts at all, the language gave at least one: a design no
 * text of which is translated is not a page in that language.
 */
export function layoutPagesComplete(reports: readonly LayoutTextReport[]): LayoutPagesComplete {
  const whole = (list: readonly LayoutTextReport[]) => {
    const hasTexts = list.some((report) => report.texts > 0)
    const anyGiven = list.some((report) => report.given > 0)
    return list.every((report) => report.complete) && (!hasTexts || anyGiven)
  }
  const of = (...groups: LayoutTextGroup[]) =>
    reports.filter((report) => groups.includes(report.group))
  const pageIds = [
    ...new Set(of("page").flatMap((report) => (report.page_id ? [report.page_id] : []))),
  ]
  return {
    shell: whole(of("header", "footer", "settings")),
    home: whole(of("home")),
    product: whole(of("product")),
    category: whole(of("category")),
    pages: Object.fromEntries(
      pageIds.map((id) => [id, whole(of("page").filter((report) => report.page_id === id))])
    ),
  }
}
