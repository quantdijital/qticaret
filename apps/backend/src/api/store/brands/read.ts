import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { BRANDS_MODULE } from "../../../modules/brands"
import type BrandsModuleService from "../../../modules/brands/service"
import type { BrandRecord } from "../../../modules/brands/service"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import {
  approvedSourceIds,
  inLanguage,
  servedTranslation,
  servedTranslations,
} from "../../../workflows/translations/store-reads"

/**
 * What a storefront lists of a brand; ids of files and the switch stay
 * inside, and so does its text (up to 20,000 characters, adr/0075): only
 * the brand's own page reads it (`storeBrand`).
 */
export const storeBrandSummary = (brand: BrandRecord) => ({
  id: brand.id,
  name: brand.name,
  handle: brand.handle,
  logo_url: brand.logo_url,
  // Read on the server when the logo was set; null when unknown (the theme then waits for the file)
  logo_width: brand.logo_width,
  logo_height: brand.logo_height,
})

/** What a brand's page shows of it: the list's fields and its plain text. */
export const storeBrand = (brand: BrandRecord) => ({
  ...storeBrandSummary(brand),
  description: brand.description,
})

/** An active brand, or 404: an inactive brand's page is not public. */
export async function activeBrand(container: MedusaContainer, id: string): Promise<BrandRecord> {
  const [brand] = await container
    .resolve<BrandsModuleService>(BRANDS_MODULE)
    .listBrands({ id, is_active: true }, { take: 1 })
  if (!brand) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "brands.unknown")
  }
  return brand
}

/**
 * A brand in `locale` (adr/0089 §6): its approved, complete row's name and
 * description, or 404 as if it were not there; the default language as is.
 */
export async function brandInLanguage(
  container: MedusaContainer,
  brand: BrandRecord,
  locale: string
): Promise<BrandRecord> {
  if (locale === CATALOG_LOCALE) {
    return brand
  }
  const row = await servedTranslation(container, "brand", brand, locale)
  return inLanguage("brand", brand, row)
}

/** The brands a list in `locale` may hold (its paging filter); null in the default language. */
export async function listableBrandIds(
  container: MedusaContainer,
  locale: string
): Promise<string[] | null> {
  return locale === CATALOG_LOCALE ? null : approvedSourceIds(container, "brand", locale)
}

/** A page of brands in `locale`: the served ones, in the language. */
export async function brandsInLanguage(
  container: MedusaContainer,
  brands: BrandRecord[],
  locale: string
): Promise<BrandRecord[]> {
  if (locale === CATALOG_LOCALE) {
    return brands
  }
  const served = await servedTranslations(container, "brand", brands, locale)
  return brands.flatMap((brand) => {
    const row = served.get(brand.id)
    return row ? [inLanguage("brand", brand, row)] : []
  })
}
