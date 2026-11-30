import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { EmailProductCard } from "../../lib/messaging/templates/layout"
import { URL_REGISTRY_MODULE } from "../../modules/url-registry"
import type UrlRegistryModuleService from "../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES, CATALOG_LOCALE } from "../catalog/entity-paths"
import { priceDisplays } from "../pricing/price-display"
import { PRODUCT_FACT_FIELDS, productFacts } from "../seo/facts"
import type { FactRow } from "../seo/facts"

/** What a campaign shows of the catalogue: product cards and category links, read when it goes. */

/** A price as the e-mail shows it, in the campaign's currency (`try` for every campaign today). */
export const moneyText = (amount: number, currency = "try"): string =>
  new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount)

/** The active storefront paths of these records. */
async function pathsOf(
  container: MedusaContainer,
  entityType: string,
  ids: string[],
  locale: string = CATALOG_LOCALE
) {
  if (ids.length === 0) {
    return new Map<string, string>()
  }
  const entries = await container
    .resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
    .listUrlEntries(
      { locale, entity_type: entityType, entity_id: ids, status: "active" },
      { select: ["entity_id", "path"], take: ids.length }
    )
  return new Map(entries.map((entry) => [entry.entity_id, entry.path]))
}

/**
 * The cards' products as they sell now (adr/0050 §4): published only, the
 * cheapest variant's price and, where the 30-day rule allows, the price
 * struck through, from the facts the product page's JSON-LD is built from.
 */
export async function productCards(
  container: MedusaContainer,
  ids: string[],
  link: (href: string) => string | null,
  currency = "try"
): Promise<Map<string, EmailProductCard>> {
  if (ids.length === 0) {
    return new Map()
  }
  const money = (amount: number) => moneyText(amount, currency)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "title", "thumbnail", ...PRODUCT_FACT_FIELDS],
    filters: { id: ids, status: "published" },
  })
  const rows = data as (FactRow & { id: string })[]
  const variants = rows.flatMap((row) => (row.variants ?? []).flatMap((each) => each?.id ?? []))
  const [displays, paths] = await Promise.all([
    priceDisplays(container, variants, currency),
    pathsOf(container, CATALOG_ENTITY_TYPES.product, ids),
  ])
  const cards = new Map<string, EmailProductCard>()
  for (const row of rows) {
    const facts = productFacts(row, null, "", displays)
    const [cheapest] = facts.variants
      .filter((variant) => variant.price !== null)
      .sort((a, b) => (a.price ?? 0) - (b.price ?? 0))
    const path = paths.get(row.id)
    cards.set(row.id, {
      title: facts.name,
      url: path ? link(path) : null,
      image: facts.images[0] ?? null,
      price: cheapest?.price ? money(cheapest.price) : null,
      before: cheapest?.strikethrough ? money(cheapest.strikethrough) : null,
    })
  }
  return cards
}

export async function categoryLinks(
  container: MedusaContainer,
  ids: string[],
  link: (href: string) => string | null
) {
  if (ids.length === 0) {
    return new Map<string, { title: string; url: string | null }>()
  }
  const [{ data }, paths] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "product_category",
      fields: ["id", "name"],
      filters: { id: ids },
    }),
    pathsOf(container, CATALOG_ENTITY_TYPES.category, ids),
  ])
  return new Map(
    (data as { id: string; name: string }[]).map((row) => {
      const path = paths.get(row.id)
      return [row.id, { title: row.name, url: path ? link(path) : null }] as const
    })
  )
}
