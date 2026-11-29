import type { MedusaContainer } from "@medusajs/framework/types"
import { priceSentence, shippingSentence } from "../../lib/seo/resolve"
import { deepestCategory } from "../../lib/catalog"
import { standaloneThreshold } from "../../lib/promotions/free-shipping"
import { storedSummaryText } from "../../lib/catalog/summary"
import { productText, shortDescription } from "../../lib/seo/product-text"
import type { SeoSubject } from "../../lib/seo/resolve"
import { CATALOG_LOCALE } from "../../lib/seo/locales"
import { priceDisplays } from "../pricing/price-display"
import { LIRA } from "../../lib/international/markets"
import { marketCurrency } from "../international/markets"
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
import type { HighlightValue } from "./highlight"
import { MEDIA_FIELDS, SEO_FIELDS, imageOf, mainImageOf, rowOf, trailOf } from "./payload-sources"
import type { CategoryRow, MediaRow, SeoMetaRow } from "./payload-sources"
import { markedCategories } from "../catalog/restrictions"
import { returnPolicy } from "../returns/policy"
import { productVideoFacts } from "./video-facts"
import { datedFactsOf } from "./dated-facts"
import { productInLanguage } from "./payload-language"

/** A product page's `seo` subject (adr/0015), moved out of `payload.ts`. */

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

export async function productSubject(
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
  // The page's market (docs/24 D1-5, K12): `/en` prices in the international currency while
  // the shop sells abroad, so the offers say what the page shows
  const currency = await marketCurrency(container, locale)
  const lira = currency === LIRA
  // The price the shopper pays now and, where the 30-day rule allows, the one struck through
  const displays = await priceDisplays(
    container,
    (product.variants ?? []).flatMap((variant) => (variant ? [variant.id] : [])),
    currency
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
      // The shop's shipping table is in lira: a foreign offer names no shipping rate (D1-3)
      lira ? shipping : undefined,
      returns,
      restricted
    ),
    ...(lira ? {} : { currency }),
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
      // In lira words ("1.250,00 TL"): none in another currency
      fiyat_cümlesi: lira
        ? priceSentence(facts.variants.flatMap((variant) => variant.price ?? []))
        : null,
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
