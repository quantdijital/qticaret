import type { z } from "@medusajs/framework/zod"
import { textSlotsOf } from "../translations/slots"
import type { TextSlot } from "../translations/slots"
import type { LayoutDocument } from "./layout"
import {
  categorySection,
  footerSection,
  headerSection,
  pageSection,
  productSection,
} from "./layout-sections"
import { contentPageSection } from "./layout-pages"
import { layoutSettings } from "./layout-settings"
import { isMainType } from "./sections/main"

/**
 * The storefront design's texts by language (adr/0089 Ek C5): the design
 * (sections, their order, variants, settings, images, links' targets) is
 * one, in the default language; another language holds only the texts,
 * by section id and the text's path inside the section:
 * `{ "<section id>": { "slides.0.heading": "…" }, "$settings": { … } }`.
 * Which leaves are texts the sections' own schemas say (`translatable`).
 */

/** A language's texts: by section id (or `SETTINGS_KEY`), then by the text's path. */
export type LayoutTextMap = Record<string, Record<string, unknown>>

/** The shared settings' texts (trust badges); a section id never starts with `$`. */
export const SETTINGS_KEY = "$settings"

export type LayoutTextGroup =
  "header" | "home" | "footer" | "product" | "category" | "page" | "settings"

/** A part of the design with texts of its own: a section, or the shared settings. */
export interface LayoutTextPart {
  key: string
  group: LayoutTextGroup
  /** The content page a page section belongs to. */
  page_id: string | null
  /** The section's type; null for the settings. */
  type: string | null
  /**
   * A page's main section (the header and footer bars, the product's and
   * the category's blocks) or the settings: never left out, as the page
   * cannot be drawn without it; a part of it without its texts is.
   */
  whole: boolean
  slots: TextSlot[]
}

const GROUPS: readonly [Exclude<LayoutTextGroup, "page" | "settings">, z.ZodType][] = [
  ["header", headerSection],
  ["home", pageSection],
  ["footer", footerSection],
  ["product", productSection],
  ["category", categorySection],
]

/** Every part of `doc` that holds text, in the document's order; parts without text included. */
export function layoutTextParts(doc: LayoutDocument): LayoutTextPart[] {
  const parts: LayoutTextPart[] = []
  for (const [group, schema] of GROUPS) {
    for (const section of doc[group] as readonly { id: string; type: string }[]) {
      parts.push({
        key: section.id,
        group,
        page_id: null,
        type: section.type,
        whole: isMainType(section.type),
        slots: textSlotsOf(schema, section),
      })
    }
  }
  for (const page of doc.pages) {
    for (const section of page.sections) {
      parts.push({
        key: section.id,
        group: "page",
        page_id: page.page_id,
        type: section.type,
        whole: false,
        slots: textSlotsOf(contentPageSection, section),
      })
    }
  }
  // The menu set a look carries is the menus' own (adr/0064 §2), translated there
  const settings = Object.fromEntries(
    Object.entries(doc.settings).filter(([key]) => key !== "menus")
  )
  parts.push({
    key: SETTINGS_KEY,
    group: "settings",
    page_id: null,
    type: null,
    whole: true,
    slots: textSlotsOf(layoutSettings, settings),
  })
  return parts
}
