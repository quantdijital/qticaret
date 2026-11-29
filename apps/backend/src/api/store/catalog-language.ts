import type { MedusaContainer } from "@medusajs/framework/types"
import { CATALOG_LOCALE } from "../../lib/seo/locales"
import { CATALOG_EXTENSION_MODULE } from "../../modules/catalog-extension"
import type CatalogExtensionModuleService from "../../modules/catalog-extension/service"
import type { CollectionExtensionRow } from "../../workflows/catalog/collection-fields"
import type { StoreCategoryImage } from "../../workflows/catalog/category-images"
import { inLanguageOrBlank, servedTranslations } from "../../workflows/translations/store-reads"
import type { Row } from "../../workflows/translations/target"

/**
 * The catalog's own texts beyond Medusa's in another language (adr/0089 Ek
 * C4 part 2): a collection's text and cover alt, a category's document and
 * its picture's alt. The page itself stands without them, so a record
 * without a served row shows none of them: never the Turkish text (K22).
 * The picture, visibility and everything else are the source's.
 */

const catalog = (container: MedusaContainer) =>
  container.resolve<CatalogExtensionModuleService>(CATALOG_EXTENSION_MODULE)

/** A collection's own row in `locale`; the default language's as is. */
export async function collectionTextInLanguage(
  container: MedusaContainer,
  own: CollectionExtensionRow | null,
  locale: string
): Promise<CollectionExtensionRow | null> {
  if (locale === CATALOG_LOCALE || !own?.id) {
    return own
  }
  const source = own as Row
  const served = await servedTranslations(container, "collection_extension", [source], locale)
  return inLanguageOrBlank("collection_extension", own, served.get(source.id))
}

/** A category's document in `locale`: its served row's, else none. */
export async function categoryDocInLanguage(
  container: MedusaContainer,
  categoryId: string,
  stored: unknown,
  locale: string
): Promise<unknown> {
  if (locale === CATALOG_LOCALE) {
    return stored
  }
  const sources = (await catalog(container).listCategoryExtensions(
    { category_id: categoryId },
    { select: ["id", "description_doc"], take: 1 }
  )) as unknown as Row[]
  const served = await servedTranslations(container, "category_extension", sources, locale)
  const source = sources[0]
  return (source && served.get(source.id)?.["description_doc"]) ?? null
}

/** Category pictures in `locale`: each alt text the served row's, else none. */
export async function categoryImagesInLanguage(
  container: MedusaContainer,
  images: StoreCategoryImage[],
  locale: string
): Promise<StoreCategoryImage[]> {
  if (locale === CATALOG_LOCALE || images.length === 0) {
    return images
  }
  const sources = (await catalog(container).listCategoryImages(
    { category_id: images.map((image) => image.category_id) },
    { select: ["id", "category_id", "alt"], take: null }
  )) as unknown as Row[]
  const served = await servedTranslations(container, "category_image", sources, locale)
  const altOf = new Map(
    sources.map((source) => [
      source["category_id"] as string,
      (served.get(source.id)?.["alt"] as string | null | undefined) ?? null,
    ])
  )
  return images.map((image) => ({ ...image, alt: altOf.get(image.category_id) ?? null }))
}
