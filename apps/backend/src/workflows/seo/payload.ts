import type { MedusaContainer } from "@medusajs/framework/types"
import { priceSentence, resolveSeoPayload, shippingSentence } from "../../lib/seo/resolve"
import { deepestCategory } from "../../lib/catalog"
import { standaloneThreshold } from "../../lib/promotions/free-shipping"
import { storedSummaryText } from "../../lib/catalog/summary"
import { productText, shortDescription } from "../../lib/seo/product-text"
import type { SeoPayload, SeoSubject } from "../../lib/seo/resolve"
import { CATALOG_LOCALE, storefrontPathIn } from "../../lib/seo/locales"
import type { UrlOwner } from "../../modules/url-registry/validation"
import { COLLECTION_EXTENSION_FIELDS } from "../catalog/collection-fields"
import type { CollectionExtensionRow } from "../catalog/collection-fields"
import { CATALOG_ENTITY_TYPES } from "../catalog/entity-paths"
import { priceDisplays } from "../pricing/price-display"
import { shopShippingOptions } from "../shipping/shop-options"
import { PRODUCT_REVIEWS_MODULE } from "../../modules/product-reviews"
import type ProductReviewsModuleService from "../../modules/product-reviews/service"
import { PRODUCT_FACT_FIELDS, productFacts } from "./facts"
import type { FactRow, ShippingFacts } from "./facts"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type {
  PromotionSettings,
  ShippingSettings,
  StoreSettings,
} from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import type { Condition } from "../../lib/seo/jsonld"
import { highlightText } from "./highlight"
import { authorSubject } from "./payload-author"
import { contentSubject, landingSubject, termSubject } from "./payload-content"
import { SALE_LISTING } from "../pricing/sale-products"
import { saleSubject } from "./sale-page"
import type { HighlightValue } from "./highlight"
import {
  MEDIA_FIELDS,
  alternatesOf,
  SEO_FIELDS,
  imageOf,
  listingItems,
  mainImageOf,
  rowOf,
  shopOf,
  trailOf,
} from "./payload-sources"
import type { MediaRow } from "./payload-sources"
import type { CategoryRow, SeoMetaRow } from "./payload-sources"
import { markedCategories } from "../catalog/restrictions"
import { returnPolicy } from "../returns/policy"
import { productVideoFacts } from "./video-facts"
import { datedFactsOf } from "./dated-facts"
import { categoryInLanguage, postInLanguage, productInLanguage } from "./payload-language"

/**
 * Loads what a page's `seo` object needs (adr/0015) and builds it with
 * `lib/seo/resolve`: the record, its own SEO fields, the shop's settings,
 * its trail of categories and its share image.
 */

interface ProductRow extends Omit<FactRow, "product_extension"> {
  id: string
  subtitle?: string | null
  description?: string | null
  categories?: (CategoryRow | null)[] | null
  product_extension?: {
    id?: string | null
    primary_category_id?: string | null
    condition?: Condition | null
    summary_doc?: unknown
    booking_mode?: string | null
  } | null
  attribute_values?: (HighlightValue | null)[] | null
  brand?: { id?: string; name: string } | null
  media_assets?: (MediaRow | null)[] | null
  seo_meta?: SeoMetaRow | null
}

// The primary category, else the deepest one the product is in (docs/13 §2.2)
function primaryCategory(product: ProductRow): CategoryRow | null {
  const categories = (product.categories ?? []).filter((row): row is CategoryRow => row !== null)
  const chosen = product.product_extension?.primary_category_id
  return categories.find((row) => row.id === chosen) ?? deepestCategory(categories) ?? null
}

/**
 * The shop's shipping rules and product units, for offers and the
 * shipping sentence (F7.8), and whether shoppers see an option the table
 * prices.
 */
export async function shippingFactsOf(container: MedusaContainer): Promise<ShippingFacts> {
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const [shipping, store, promotions, options] = await Promise.all([
    settings.getSection("shipping") as Promise<unknown> as Promise<ShippingSettings>,
    settings.getSection("store") as Promise<unknown> as Promise<StoreSettings>,
    settings.getSection("promotions") as Promise<unknown> as Promise<PromotionSettings>,
    shopShippingOptions(container),
  ])
  return {
    settings: shipping,
    units: { weight_unit: store.weight_unit, dimension_unit: store.dimension_unit },
    table_offered: options.some((option) => option.pricing === "table" && option.in_store),
    free_shipping_threshold: standaloneThreshold(promotions),
  }
}

async function productSubject(
  container: MedusaContainer,
  id: string,
  path: string,
  locale: string = CATALOG_LOCALE
) {
  const product = await rowOf<ProductRow>(
    container,
    "product",
    [
      "id",
      "title",
      "subtitle",
      "description",
      "thumbnail",
      "categories.id",
      "categories.name",
      "categories.mpath",
      "product_extension.id",
      "product_extension.primary_category_id",
      "product_extension.summary_doc",
      ...PRODUCT_FACT_FIELDS,
      "variants.prices.amount",
      "variants.prices.currency_code",
      "variants.prices.price_list_id",
      "attribute_values.*",
      "attribute_values.definition.*",
      "brand.id",
      "brand.name",
      ...MEDIA_FIELDS,
      ...SEO_FIELDS,
    ],
    id
  )
  if (!product) {
    return null
  }
  const category = primaryCategory(product)
  const description = product.description ?? ""
  const subtitle = product.subtitle?.trim() ?? ""
  // adr/0055 Ek 2026-11-06: the short description's plain text, the text's stand-in where it says less
  const summary = storedSummaryText(product.product_extension?.summary_doc)
  // The price the shopper pays now and, where the 30-day rule allows, the one struck through
  const displays = await priceDisplays(
    container,
    (product.variants ?? []).flatMap((variant) => (variant ? [variant.id] : [])),
    "try"
  )
  const [shipping, returns, restricted, videos, dated] = await Promise.all([
    shippingFactsOf(container),
    returnPolicy(container),
    markedCategories(container),
    productVideoFacts(container, product.id),
    datedFactsOf(container, product.id, product.product_extension?.booking_mode),
  ])
  const facts = {
    ...productFacts(
      product,
      product.brand?.name ?? null,
      productText(description, summary),
      displays,
      shipping,
      returns,
      restricted
    ),
    // F10.6: the stars of the approved reviews the page shows
    rating:
      (
        await container
          .resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
          .ratingsOf([product.id])
      ).get(product.id) ?? null,
    // adr/0069 §9: the ready videos the page shows, a `VideoObject` each
    videos,
    // adr/0076 §10: a dated product's trip or events beside its `Product`
    dated,
  }
  const subject: SeoSubject = {
    kind: "product",
    path,
    name: product.title,
    description,
    tokens: {
      kategori: category?.name ?? null,
      kısa_açıklama: shortDescription(summary, subtitle, description),
      fiyat_cümlesi: priceSentence(facts.variants.flatMap((variant) => variant.price ?? [])),
      öne_çıkan_attribute: highlightText(product.attribute_values ?? []),
      marka: product.brand?.name ?? null,
      kargo_cümlesi: shippingSentence(
        shipping.settings.handling_days_min,
        shipping.settings.handling_days_max,
        facts.shippingClass?.free === true
      ),
    },
    overrides: product.seo_meta ?? null,
    image: await imageOf(
      container,
      product.seo_meta,
      mainImageOf(product.thumbnail, product.media_assets)
    ),
    trail: category ? await trailOf(container, category, true) : [],
    product: facts,
    summary,
  }
  return locale === CATALOG_LOCALE
    ? subject
    : productInLanguage(
        container,
        subject,
        {
          id: product.id,
          brandId: product.brand?.id ?? null,
          categoryIds: category ? (category.mpath ?? category.id).split(".") : [],
          extensionId: product.product_extension?.id ?? null,
          seo: product.seo_meta ?? null,
        },
        locale
      )
}

async function categorySubject(
  container: MedusaContainer,
  id: string,
  path: string,
  locale: string = CATALOG_LOCALE
) {
  const category = await rowOf<CategoryRow>(
    container,
    "product_category",
    ["id", "name", "description", "mpath", ...SEO_FIELDS],
    id
  )
  if (!category) {
    return null
  }
  const subject: SeoSubject = {
    kind: "category",
    path,
    name: category.name,
    description: category.description ?? "",
    tokens: {},
    overrides: category.seo_meta ?? null,
    image: await imageOf(container, category.seo_meta, null),
    trail: await trailOf(container, category, false),
    listing: await listingItems(container, {
      entity_type: CATALOG_ENTITY_TYPES.category,
      entity_id: id,
    }),
  }
  return locale === CATALOG_LOCALE
    ? subject
    : categoryInLanguage(
        container,
        subject,
        {
          id,
          ancestorIds: (category.mpath ?? category.id).split(".").slice(0, -1),
          seo: category.seo_meta ?? null,
        },
        locale
      )
}

// A blog post in another language takes its language row's words (`postInLanguage`)
async function postSubject(container: MedusaContainer, id: string, path: string, locale: string) {
  const subject = await contentSubject(container, id, path)
  return subject && locale !== CATALOG_LOCALE
    ? postInLanguage(container, subject, { id, seo: subject.overrides }, locale)
    : subject
}

async function collectionSubject(container: MedusaContainer, id: string, path: string) {
  const collection = await rowOf<{
    id: string
    title: string
    seo_meta?: SeoMetaRow | null
    collection_extension?: CollectionExtensionRow | null
  }>(
    container,
    "product_collection",
    ["id", "title", ...COLLECTION_EXTENSION_FIELDS, ...SEO_FIELDS],
    id
  )
  if (!collection) {
    return null
  }
  // Its text and picture are its own row's: the description's and the share image's fallbacks
  const own = collection.collection_extension ?? null
  const subject: SeoSubject = {
    kind: "collection",
    path,
    name: collection.title,
    description: own?.description ?? "",
    tokens: {},
    overrides: collection.seo_meta ?? null,
    image: await imageOf(container, collection.seo_meta, own?.image_url ?? null),
    trail: [],
    listing: await listingItems(container, {
      entity_type: CATALOG_ENTITY_TYPES.collection,
      entity_id: id,
    }),
  }
  return subject
}

async function brandSubject(container: MedusaContainer, id: string, path: string) {
  const brand = await rowOf<{
    id: string
    name: string
    description?: string | null
    logo_url?: string | null
    seo_meta?: SeoMetaRow | null
  }>(container, "brand", ["id", "name", "description", "logo_url", ...SEO_FIELDS], id)
  if (!brand) {
    return null
  }
  const subject: SeoSubject = {
    kind: "brand",
    path,
    name: brand.name,
    description: brand.description ?? "",
    tokens: {},
    overrides: brand.seo_meta ?? null,
    image: await imageOf(container, brand.seo_meta, brand.logo_url),
    trail: [],
    listing: await listingItems(container, {
      entity_type: CATALOG_ENTITY_TYPES.brand,
      entity_id: id,
    }),
  }
  return subject
}

const SUBJECTS: Readonly<
  Record<
    string,
    (
      container: MedusaContainer,
      id: string,
      path: string,
      locale: string
    ) => Promise<SeoSubject | null>
  >
> = {
  [CATALOG_ENTITY_TYPES.product]: productSubject,
  [CATALOG_ENTITY_TYPES.category]: categorySubject,
  [CATALOG_ENTITY_TYPES.collection]: collectionSubject,
  [CATALOG_ENTITY_TYPES.brand]: brandSubject,
  [CATALOG_ENTITY_TYPES.page]: contentSubject,
  [CATALOG_ENTITY_TYPES.post]: postSubject,
  [CATALOG_ENTITY_TYPES.landing]: landingSubject,
  [CATALOG_ENTITY_TYPES.post_category]: termSubject,
  [CATALOG_ENTITY_TYPES.post_tag]: termSubject,
  [CATALOG_ENTITY_TYPES.post_author]: authorSubject,
  [SALE_LISTING]: saleSubject,
}

/**
 * The `seo` object of a live page at registry `path` in `locale`, or null
 * for a kind without one: its canonical the page's own address in that
 * language, its hreflang the record's other published languages (B-5).
 */
export async function seoPayloadFor(
  container: MedusaContainer,
  owner: UrlOwner,
  path: string,
  locale: string = CATALOG_LOCALE
): Promise<SeoPayload | null> {
  const load = Object.hasOwn(SUBJECTS, owner.entity_type) ? SUBJECTS[owner.entity_type] : undefined
  if (!load) {
    return null
  }
  const [subject, shop] = await Promise.all([
    load(container, owner.entity_id, storefrontPathIn(locale, path), locale),
    shopOf(container),
  ])
  if (!subject) {
    return null
  }
  // No query while the shop names no language besides Turkish
  const alternates = await alternatesOf(container, owner, shop.locales ?? [])
  return resolveSeoPayload({ ...subject, locale, alternates }, shop)
}
