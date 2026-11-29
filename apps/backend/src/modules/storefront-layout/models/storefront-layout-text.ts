import { model } from "@medusajs/framework/utils"
import { TRANSLATION_STATUSES } from "../../../lib/translations/status"

/**
 * The storefront design's texts in a language other than the default
 * (adr/0089 Ek C5): the design itself (`storefront_layout`) is one and
 * holds the default language's words; this row holds only another
 * language's, by section id and the text's path
 * (`lib/storefront/layout-texts.ts`). Staff edit `draft`; publishing the
 * design copies it, pruned to the published sections, to `published`
 * when the row is approved. One row per language.
 */
export const StorefrontLayoutText = model
  .define("storefront_layout_text", {
    id: model.id({ prefix: "sflt" }).primaryKey(),
    /** A storefront language that is not the default one (`translationLocaleOf`). */
    locale: model.text(),
    /** The texts as staff saved them (`LayoutTextMap`). */
    draft: model.json(),
    /** The texts that went live with the last publication; null until then. */
    published: model.json().nullable(),
    published_at: model.dateTime().nullable(),
    /** Only an approved row is published (adr/0089 §4, docs/24 K14). */
    translation_status: model.enum([...TRANSLATION_STATUSES]).default("approved"),
    /** The staff member who last saved the draft. */
    updated_by: model.text().nullable(),
  })
  .indexes([{ on: ["locale"], unique: true, where: "deleted_at IS NULL" }])
