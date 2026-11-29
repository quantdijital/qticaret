import type { MedusaContainer } from "@medusajs/framework/types"
import type { StoredAddon } from "../../../../../lib/catalog/addons"
import { addonsInLanguage, storedAddonTextMap } from "../../../../../lib/catalog/addons/text-map"
import type { LanguageAddon } from "../../../../../lib/catalog/addons/text-map"
import { isPublishedStatus } from "../../../../../lib/translations"
import type { TranslationStatus } from "../../../../../lib/translations"
import { productExtensionIdOf } from "../../../../http/translation-admin"
import { languageRowOf } from "../../../../../workflows/translations/target"
import { translationTargetOf } from "../../../../../workflows/translations/targets"

/**
 * A product's add-ons in another language (adr/0089 Ek C4 part 2): their
 * texts from the product's approved language row, null where it has none
 * (never Turkish); kinds, rules and prices the source's, as the server
 * prices the line from them alone. `complete` tells the storefront whether
 * every text is there (it may leave the form out until then).
 */
export async function addonsInLocale(
  container: MedusaContainer,
  productId: string,
  addons: StoredAddon[],
  locale: string
): Promise<{ addons: LanguageAddon[]; translation: { locale: string; complete: boolean } }> {
  const sourceId = addons.length > 0 ? await productExtensionIdOf(container, productId) : null
  const row = sourceId
    ? await languageRowOf(container, translationTargetOf("product_extension"), sourceId, locale)
    : null
  const approved =
    row && isPublishedStatus(row["translation_status"] as TranslationStatus) ? row : null
  const translated = addonsInLanguage(addons, storedAddonTextMap(approved?.["addon_texts"]))
  return { addons: translated.addons, translation: { locale, complete: translated.complete } }
}
