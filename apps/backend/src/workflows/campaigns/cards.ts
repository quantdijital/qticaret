import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { EmailProductCard } from "../../lib/messaging/templates/layout"
import { currentMessageLocale } from "../../lib/messaging/locale"
import { storefrontPathIn } from "../../lib/seo/locales"
import { URL_REGISTRY_MODULE } from "../../modules/url-registry"
import type UrlRegistryModuleService from "../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES, CATALOG_LOCALE } from "../catalog/entity-paths"
import { categoryNamesIn, rowsInLocale } from "../marketing/feed-catalog-locale"
import type { LocaleSourceRow } from "../marketing/feed-catalog-locale"
import { priceDisplays } from "../pricing/price-display"
import { PRODUCT_FACT_FIELDS, productFacts } from "../seo/facts"
import type { FactRow } from "../seo/facts"

/**
 * What a campaign shows of the catalogue: product cards and category
 * links, read when it goes, in the language of the message being made
 * (`withMessageLocale`, docs/27 M3): a record whole in that language
 * (the Store API's rule, `rowsInLocale`) with an address there gives its
 * name and `/en/...` path; any other its Turkish name and path. Prices
 * stay in the campaign's currency, whatever the recipient's market.
 */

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
  const locale = currentMessageLocale()
  const translated = locale !== CATALOG_LOCALE
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "thumbnail",
      ...PRODUCT_FACT_FIELDS,
      // What the language's completeness measures (the Store API's own)
      ...(translated
        ? [
            "description",
            "product_extension.id",
            "product_extension.summary_doc",
            "product_extension.description_doc",
          ]
        : []),
    ],
    filters: { id: ids, status: "published" },
  })
  const rows = data as Row[]
  const variants = rows.flatMap((row) => (row.variants ?? []).flatMap((each) => each?.id ?? []))
  const [displays, paths, own] = await Promise.all([
    priceDisplays(container, variants, currency),
    pathsOf(container, CATALOG_ENTITY_TYPES.product, ids),
    translated ? rowsIn(container, rows, locale) : null,
  ])
  const cards = new Map<string, EmailProductCard>()
  for (const row of rows) {
    const there = own?.rows.get(row.id)
    const ownPath = own?.paths.get(row.id)
    const shown = there && ownPath ? there : row
    const facts = productFacts(shown, null, "", displays)
    const [cheapest] = facts.variants
      .filter((variant) => variant.price !== null)
      .sort((a, b) => (a.price ?? 0) - (b.price ?? 0))
    const path = there && ownPath ? storefrontPathIn(locale, ownPath) : paths.get(row.id)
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

type Row = FactRow & LocaleSourceRow & { id: string }

/** The products whole in `locale`, in its texts, and their addresses there. */
async function rowsIn(container: MedusaContainer, rows: Row[], locale: string) {
  const [inLocale, paths] = await Promise.all([
    rowsInLocale(container, rows, locale),
    pathsOf(
      container,
      CATALOG_ENTITY_TYPES.product,
      rows.map((row) => row.id),
      locale
    ),
  ])
  return { rows: new Map(inLocale.map((row) => [row.id, row])), paths }
}

export async function categoryLinks(
  container: MedusaContainer,
  ids: string[],
  link: (href: string) => string | null
) {
  if (ids.length === 0) {
    return new Map<string, { title: string; url: string | null }>()
  }
  const locale = currentMessageLocale()
  const translated = locale !== CATALOG_LOCALE
  const [{ data }, paths, names, ownPaths] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "product_category",
      fields: ["id", "name"],
      filters: { id: ids },
    }),
    pathsOf(container, CATALOG_ENTITY_TYPES.category, ids),
    translated ? categoryNamesIn(container, ids, locale) : new Map<string, string>(),
    translated ? pathsOf(container, CATALOG_ENTITY_TYPES.category, ids, locale) : null,
  ])
  return new Map(
    (data as { id: string; name: string }[]).map((row) => {
      const name = names.get(row.id)
      const ownPath = ownPaths?.get(row.id)
      // Its language's name and address together, or the Turkish pair
      const [title, path] =
        name && ownPath ? [name, storefrontPathIn(locale, ownPath)] : [row.name, paths.get(row.id)]
      return [row.id, { title, url: path ? link(path) : null }] as const
    })
  )
}
