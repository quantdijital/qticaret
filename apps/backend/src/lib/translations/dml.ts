import { model } from "@medusajs/framework/utils"
import { CATALOG_LOCALE } from "../seo/locales"
import { TRANSLATION_STATUSES } from "./status"

/**
 * A model's language columns (adr/0089 §1): the row's language and its
 * review state. A model with language rows spreads these into its
 * definition and adds the self relations by hand (DML needs the model):
 *
 *   source: model.belongsTo(() => X, { mappedBy: "translations" }).nullable(),
 *   translations: model.hasMany(() => X, { mappedBy: "source" }),
 *
 * with `.cascades({ delete: ["translations"] })`, the unique
 * `(source_id, locale)` index, and its one-per-shop unique indexes kept to
 * source rows (`source_id IS NULL`).
 */
export const languageColumns = () => ({
  // Text, not an enum: a new language needs no migration (adr/0089 §8)
  locale: model.text().default(CATALOG_LOCALE),
  translation_status: model.enum([...TRANSLATION_STATUSES]).default("approved"),
})
