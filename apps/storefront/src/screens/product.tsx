import type { Resolution } from "@qticaret/types"
import { currencyOf } from "@qticaret/ui"
import { subscribeNewsletter } from "@/app/actions/newsletter"
import { themeActions } from "@/lib/theme-actions"
import { requestT } from "@/lib/i18n/request"
import { visitorPath } from "@/lib/i18n/visitor-path"
import { productEvents } from "@/lib/analytics/payloads"
import { TrackEvents } from "@/lib/analytics/TrackEvents"
import { visitorAmounts } from "@/lib/analytics/tags"
import { JsonLd } from "@/lib/seo/JsonLd"
import {
  legalIdentity,
  pathsOf,
  priceDisplays,
  productById,
  storefrontSettings,
} from "@/lib/store-api/requests"
import { currentCustomer } from "@/lib/account/auth"
import { productAddonsOrNone } from "@/lib/cart/addons"
import { productBooking } from "@/lib/booking/store"
import { EMPTY_BOOKING, bookingViewOf } from "@/lib/views/booking"
import { linkedProductIds } from "@/lib/store-api/extras"
import { installmentSummaries } from "@/lib/store-api/installments"
import { productTexts } from "@/lib/store-api/product-description"
import { storefrontEnv } from "@/lib/env"
import { whatsappHref } from "@/lib/views/frame"
import { currentLayout } from "@/lib/views/layout"
import { addonFieldsOf } from "@/lib/views/addons"
import { shopMarks } from "@/lib/views/card-extras"
import { legalDocument, legalPath } from "@/lib/views/legal"
import { isVatExclusive, shownAmount } from "@/lib/views/price"
import { productPage, variantIdsOf } from "@/lib/views/product"
import { lowestPaidOf } from "@/lib/views/own-shipping"
import {
  isShipped,
  productShipping,
  promisesFor,
  shippingNoteOf,
} from "@/lib/views/product-shipping"
import { questionsView, relatedOf, reviewsView } from "@/lib/views/product-extras"
import { swatchLookup } from "@/lib/views/color"
import { sharedSettingsOf } from "@/lib/views/shared-settings"
import { productMainOf } from "@/lib/views/main-sections"
import { programTabOf } from "@/lib/views/program"
import { sectionViews, showsOwnCategory } from "@/lib/views/sections"
import { theme } from "@/theme"
import { ROUTE_DEFAULT_LOCALE, routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

type Entity = Extract<Resolution, { type: "entity" }>

/**
 * A product page: the product with live prices, its brand's link and
 * `?variant=` chosen, and the sections the shop put below every product
 * (adr/0049). The shop's own rail of the product's category takes the
 * place of the storefront's fixed "similar products".
 */
export async function ProductScreen({ page, url }: { page: Entity; url: URL }) {
  const t = await requestT()
  // Another language than the shop's own (docs/24 K22): texts kept only in Turkish are left out
  const own = localeOf(t) === ROUTE_DEFAULT_LOCALE
  // The description's and short description's documents as the backend renders them (adr/0055)
  // The shop's own "similar products" for it (S3): in place of its category's when it chose some
  const [product, layout, texts, upsellIds] = await Promise.all([
    productById(page.entity_id),
    currentLayout(),
    productTexts(page.entity_id),
    linkedProductIds("upsell", [page.entity_id]),
  ])
  const ownRail = showsOwnCategory(layout.product)
  const asked = priceDisplays(variantIdsOf([product]))
  const [
    displays,
    installments,
    brandPaths,
    { storefront, free_shipping_threshold, shipping_classes, delivery, features, marks },
    reviews,
    questions,
    related,
    customer,
    sections,
    addons,
    booking,
  ] = await Promise.all([
    asked,
    // The line under the price, from the price the page shows (kept ten minutes a price)
    asked.then((shown) => installmentSummaries(product, shown)),
    product.brand
      ? pathsOf("brand", [product.brand.id])
      : Promise.resolve({} as Record<string, string>),
    storefrontSettings(),
    reviewsView(product.id, t),
    questionsView(product.id, t),
    ownRail ? Promise.resolve([]) : relatedOf(product, upsellIds),
    currentCustomer(),
    sectionViews(layout.product, t, {
      product: {
        id: product.id,
        categoryIds: (product.categories ?? []).map((category) => category.id),
        unshipped: !isShipped(product),
        upsellIds,
      },
    }),
    // A gift card takes no add-ons; none while the shop has them off (`features`: not asked then)
    // Their labels have no language rows yet (C4 part 2): none in another language
    product.product_extension?.is_gift_card || !own
      ? Promise.resolve([])
      : productAddonsOrNone(product.id),
    // A dated product's departures (adr/0076 §10); null while the shop has dated sales off
    product.product_extension?.booking_mode === "departure"
      ? productBooking(product.id)
      : Promise.resolve(null),
  ])
  // The shop's WhatsApp number comes with its contact details (adr/0048); the return
  // policy's page for the shipping card, the frame asked for it already (kept a minute)
  const requests = booking?.sale_mode === "request" || booking?.sale_mode === "both"
  const [{ whatsapp }, returnPolicy, withAmounts, privacyNotice] = await Promise.all([
    legalIdentity(),
    // Legal texts come in other languages with phase E
    own ? legalDocument("return_policy") : Promise.resolve(null),
    visitorAmounts(),
    // A call-me request's consent links the privacy notice (adr/0076 Ek 2026-11-23)
    requests ? legalDocument("privacy_notice") : Promise.resolve(null),
  ])
  // Back here after signing in, in the visitor's language (the URL is the Turkish folder's)
  const here = visitorPath(`${url.pathname}${url.search}`, localeOf(t))
  // The badges and colour names are the design's (adr/0049 Ek 2026-11-06): a preview shows its draft's
  const shared = sharedSettingsOf(layout, storefront)
  // What the shopper pays, an automatic promotion included (adr/0023 Ek 2026-11-05).
  // A wholesaler's own price never goes into the page's Open Graph (ADR-0068 §7)
  const amounts = (product.variants ?? []).flatMap((variant) => {
    const amount = isVatExclusive(variant, displays) ? null : shownAmount(variant, displays)
    return amount === null ? [] : [amount]
  })
  const lowest = amounts.length > 0 ? Math.min(...amounts) : null
  // The KDV-included price the free shipping rule reads (a wholesaler's too)
  const lowestPaid = lowestPaidOf(product, displays)
  const base = productPage({
    product,
    seo: page.seo,
    displays,
    brandPath: product.brand ? (brandPaths[product.brand.id] ?? null) : null,
    requestedVariant: url.searchParams.get("variant"),
    t,
    trustBadges: promisesFor(product, shared.trust_badges),
    swatchOf: swatchLookup(shared.color_swatches),
    descriptionHtml: texts.description,
    summaryHtml: texts.summary,
    installments,
  })
  const view = {
    ...base,
    // Attribute names and values are Turkish until their language rows (C4 part 2)
    ...(own ? {} : { specs: [], specGroups: [] }),
    reviews,
    questions,
    related,
    // The program the shop put among the description's tabs is drawn there, not again below
    ...programTabOf(sections),
    // The product's own block as the design's main section (adr/0049 Ek 2026-11-14 §7)
    main: productMainOf(layout.main),
    // The amount is the variant; the cart form asks who the card is for (adr/0025 Ek 2026-11-03)
    giftCard: features?.gift_cards === true && product.product_extension?.is_gift_card === true,
    // Picked above "add to cart"; the server prices them on the line (adr/0052)
    addons: addonFieldsOf(addons, t),
    // Departures and counts in place of "add to cart"; dated sales off: no departures, "soon"
    ...(product.product_extension?.booking_mode === "departure"
      ? {
          booking: booking
            ? bookingViewOf(
                booking,
                t,
                privacyNotice ? legalPath("privacy_notice", localeOf(t)) : null
              )
            : EMPTY_BOOKING,
        }
      : {}),
    signedIn: customer !== null,
    // adr/0087 §3: a free or surcharged product says so, with the threshold that waives it
    shippingNote: shippingNoteOf({
      product,
      classes: shipping_classes ?? [],
      threshold: free_shipping_threshold,
      lowestPaid,
      t,
    }),
    // "Kargo ve Teslimat" beside the specs (owner 2026-11-05): only what the shop set and wrote
    shipping: productShipping({
      product,
      // adr/0087 §3: a free or surcharged product's own shipping line
      classes: shipping_classes ?? [],
      threshold: free_shipping_threshold,
      lowestPaid,
      // When it leaves and arrives, the same-day hour (adr/0046 Ek 2026-11-06)
      delivery: delivery ?? null,
      badges: shared.trust_badges,
      carriers: shopMarks(marks?.carriers, t),
      shippingPath: storefront.shipping_info_path ?? null,
      returnPolicy: returnPolicy
        ? { label: returnPolicy.title, path: legalPath("return_policy", localeOf(t)) }
        : null,
      t,
    }),
    loginPath: `${routeTo("accountLogin", localeOf(t))}?sonra=${encodeURIComponent(here)}`,
    whatsappHref: whatsapp
      ? `${whatsappHref(whatsapp)}?text=${encodeURIComponent(
          t("product.whatsapp_text", {
            title: product.title,
            url: `${storefrontEnv().STOREFRONT_ORIGIN}${url.pathname}`,
          })
        )}`
      : null,
  }
  // The price the page shows, an automatic promotion included, is the one measured
  const measured = productEvents(product, base.selectedVariantId, displays, currencyOf(t))
  return (
    <>
      <TrackEvents
        events={measured.events}
        context={measured.context}
        visitorAmounts={withAmounts}
      />
      <JsonLd blocks={page.seo?.jsonLd ?? []} />
      {/* Open Graph's product type and price (React puts these in <head>) */}
      <meta property="og:type" content="product" />
      {lowest !== null && (
        <>
          <meta property="product:price:amount" content={lowest.toFixed(2)} />
          <meta property="product:price:currency" content={currencyOf(t)} />
        </>
      )}
      <theme.ProductPage view={view} t={t} actions={themeActions} subscribe={subscribeNewsletter} />
    </>
  )
}
