import { feedText, shippingCost } from "../feeds"
import type { FeedItem, FeedShop } from "../feeds"
import { CLOSED_MARKET, marketCountries, marketCurrency, pricesIncludeTax } from "../markets"
import type { InternationalMarket, MarketCurrency } from "../markets"
import { CATALOG_LOCALE } from "../seo/locales"

/**
 * A feed item as Merchant API's `ProductInput` (F10 M13, adr/0038 §3):
 * the same item the Google feed lists, so the API and the feed say the
 * same. Checked against Merchant API's products_v1 reference.
 *
 * One data source per market (docs/24 §5 row 8, §7 K13): the Turkish one
 * as it always was, and one per other storefront language, in that
 * language, with its own feed label, linking to that language's pages.
 */

export const CONTENT_LANGUAGE = "tr"
export const FEED_LABEL = "TR"

/** One market's data source in Merchant Center. */
export interface MerchantSource {
  /** The storefront language (and market) it lists. */
  locale: string
  contentLanguage: string
  /** Google's feed label: the market's root in capitals (`TR`, `EN`). */
  feedLabel: string
  countries: readonly string[]
  currency: MarketCurrency
  displayName: string
  /** Where its data source's name is kept in the shop's Google settings. */
  settingsKey: string
  /** What its offers' keys start with in `merchant_offer`; the Turkish ones have none. */
  offerKeyPrefix: string
}

/**
 * A market's data source: the Turkish one exactly as before, another one
 * by its language, in the international market's currency and countries
 * (`internationalMarket`; none and lira while the shop does not sell abroad).
 */
export function merchantSourceOf(
  locale: string,
  market: InternationalMarket = CLOSED_MARKET
): MerchantSource {
  const turkish = locale === CATALOG_LOCALE
  return {
    locale,
    contentLanguage: turkish ? CONTENT_LANGUAGE : locale,
    feedLabel: turkish ? FEED_LABEL : locale.toUpperCase(),
    countries: marketCountries(locale, market),
    currency: marketCurrency(locale, market),
    displayName: turkish ? "Quant Ticaret" : `Quant Ticaret (${locale.toUpperCase()})`,
    settingsKey: turkish ? "data_source" : `data_source_${locale}`,
    offerKeyPrefix: turkish ? "" : `${locale}~`,
  }
}

export const TURKISH_SOURCE: MerchantSource = merchantSourceOf(CATALOG_LOCALE)

/** An offer's key in `merchant_offer` for this source (a variant id never holds `~`). */
export const offerKeyOf = (source: MerchantSource, offerId: string): string =>
  `${source.offerKeyPrefix}${offerId}`

/** This source's offers among those sent, by offer id. */
export function offersOf(
  source: MerchantSource,
  sent: ReadonlyMap<string, string>
): Map<string, string> {
  const own = new Map<string, string>()
  for (const [key, hash] of sent) {
    if (source.offerKeyPrefix === "" ? !key.includes("~") : key.startsWith(source.offerKeyPrefix)) {
      own.set(key.slice(source.offerKeyPrefix.length), hash)
    }
  }
  return own
}

interface Price {
  amountMicros: string
  currencyCode: MarketCurrency
}

export interface ProductInput {
  offerId: string
  contentLanguage: string
  feedLabel: string
  productAttributes: Record<string, unknown>
}

const AVAILABILITY = {
  InStock: "IN_STOCK",
  OutOfStock: "OUT_OF_STOCK",
  BackOrder: "BACKORDER",
  PreOrder: "PREORDER",
} as const

const CONDITION = { new: "NEW", refurbished: "REFURBISHED", used: "USED", damaged: "USED" } as const

// Through cents: 499.9 is 499900000 micros, never 499899999 (TRY, USD and EUR have two decimals)
const priceIn =
  (currencyCode: MarketCurrency) =>
  (amount: number): Price => ({
    amountMicros: String(Math.round(amount * 100) * 10_000),
    currencyCode,
  })

const compact = (value: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([, each]) =>
        each !== null && each !== undefined && !(Array.isArray(each) && each.length === 0)
    )
  )

export function productInputOf(
  item: FeedItem,
  shop: FeedShop,
  source: MerchantSource = TURKISH_SOURCE
): ProductInput {
  // An item's price is what the shopper pays, tax included (K21): no source sends it net
  if (!pricesIncludeTax(source.countries)) {
    throw new Error(`google: ${source.feedLabel} needs net prices`)
  }
  const price = priceIn(source.currency)
  const onSale = item.strikethrough !== null
  // The shop's rates are Türkiye's, in lira: another market sends none (no international
  // shipping table yet), so Merchant Center's account-level shipping applies there
  const shipping = source.locale === CATALOG_LOCALE ? shippingCost(item, shop) : null
  const identified = item.gtin !== null || (item.brand !== null && item.mpn !== null)
  return {
    offerId: item.id,
    contentLanguage: source.contentLanguage,
    feedLabel: source.feedLabel,
    productAttributes: compact({
      // Cut as the feed file cuts them: at a word
      title: feedText(item.title, 150),
      description: feedText(item.description, 5000),
      link: item.link,
      imageLink: item.imageLink,
      additionalImageLinks: item.additionalImages,
      availability: AVAILABILITY[item.availability],
      condition: CONDITION[item.condition],
      brand: item.brand,
      gtins: item.gtin ? [item.gtin] : null,
      mpn: item.mpn,
      identifierExists: identified ? null : false,
      itemGroupId: item.groupId,
      productTypes: item.categoryPath.length > 0 ? [item.categoryPath.join(" > ")] : null,
      price: price(onSale ? (item.strikethrough ?? item.price) : item.price),
      salePrice: onSale ? price(item.price) : null,
      color: item.properties.color,
      size: item.properties.size,
      material: item.properties.material,
      pattern: item.properties.pattern,
      shipping:
        shipping === null
          ? null
          : source.countries.map((country) => ({ country, price: price(shipping) })),
      minHandlingTime: String(shop.handlingDays.min),
      maxHandlingTime: String(shop.handlingDays.max),
    }),
  }
}

/**
 * A product input's name for delete: its language, label and offer id,
 * base64url-encoded as Google recommends (an id may hold a slash).
 */
export const productInputName = (
  merchantId: string,
  offerId: string,
  source: MerchantSource = TURKISH_SOURCE
): string =>
  `accounts/${merchantId}/productInputs/${Buffer.from(
    `${source.contentLanguage}~${source.feedLabel}~${offerId}`
  ).toString("base64url")}`
