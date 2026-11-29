import type { MedusaContainer } from "@medusajs/framework/types"
import { CATALOG_ENTITY_TYPES, CATALOG_LOCALE } from "../catalog/entity-paths"
import { openIn } from "./locale-gate"
import type { ListingProductsAnswer } from "./listing-products"

/**
 * A listing's page in another language (docs/24 K10, K22): only the
 * products whole there (an English list links no page the language does
 * not have, nor shows a Turkish title Medusa would fall back to), and no
 * facet whose words are Turkish: brand and attribute names have no language
 * rows the listing reads yet, so those facets are left out there; price and
 * stock speak no language. The count stays the Turkish list's: a page may
 * hold fewer cards than its size (known, adr/0089 Ek C4 "liste sayfalaması").
 */
export async function listingInLanguage(
  container: Pick<MedusaContainer, "resolve">,
  answer: ListingProductsAnswer,
  locale: string
): Promise<ListingProductsAnswer> {
  if (locale === CATALOG_LOCALE) {
    return answer
  }
  const open = new Set(
    await openIn(container, CATALOG_ENTITY_TYPES.product, answer.product_ids, locale)
  )
  const { search, ...rest } = answer
  return {
    ...rest,
    product_ids: answer.product_ids.filter((id) => open.has(id)),
    facets: { ...answer.facets, brands: [], attributes: [] },
    // Its suggestions and related chips are Turkish names
    ...(search
      ? { search: { ...search, suggestions: [], related: { categories: [], brands: [] } } }
      : {}),
  }
}
