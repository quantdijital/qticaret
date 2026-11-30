import type { Metadata } from "next"
import type { StoreProductAddon } from "@qticaret/types"
import { formatMoney } from "@qticaret/ui"
import { themeActions } from "@/lib/theme-actions"
import { ADDON_ERROR_KEYS } from "@/lib/addons/errors"
import { viewCartEvents } from "@/lib/analytics/cart-payloads"
import { TrackEvents } from "@/lib/analytics/TrackEvents"
import { visitorAmounts } from "@/lib/analytics/tags"
import { addonsOfProducts } from "@/lib/cart/addons"
import { codesOf, currentCart } from "@/lib/cart/cart"
import { shopperGiftLines } from "@/lib/cart/gift"
import { cartShips } from "@/lib/cart/ships"
import { cartPastExportLimit } from "@/lib/cart/export-limit"
import { exportLimitNoticeOf } from "@/lib/views/market-notice"
import { OUT_OF_STOCK, cartShortLines, outOfStockText } from "@/lib/cart/stock"
import {
  INSUFFICIENT_STOCK,
  STOCK_COUNT_PARAM,
  insufficientStockText,
} from "@/lib/cart/stock-refusal"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { storefrontSettings } from "@/lib/store-api/requests"
import { LINK_CART_LOCKED } from "@/lib/cart/payment-link"
import { cartExtras } from "@/lib/views/cart-extras"
import { currentShared } from "@/lib/views/layout"
import {
  allShipFree,
  cartLinesOf,
  differs,
  freeShippingOf,
  lockedNoteOf,
  withAddonForms,
  withGiftLines,
  withShippingNotes,
} from "@/lib/views/cart"
import { netDiscountOf, netTotalsOf, taxLinesOf } from "@/lib/views/cart-tax"
import { wholesaleCheckoutBlocked } from "@/lib/views/cart-wholesale"
import { linePicturesOf, productPathsOf, shippingClassesOf } from "@/lib/views/line-paths"
import { shippedPromises } from "@/lib/views/product-shipping"
import { currentWholesale } from "@/lib/account/wholesale"
import { cartBooking } from "@/lib/booking/store"
import { hasBookingLines, holdViewOf, withBookingRead } from "@/lib/views/booking"
import { theme } from "@/theme"
import { localeOf } from "@qticaret/ui/lib/locale"

// docs/13 §7: the cart is noindex,nofollow (backend `system_pages`)
export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("cart.title"))
}

const CART_ERRORS = new Set([
  "cart.link_invalid",
  "cart.quantity_invalid",
  "cart.update_failed",
  "errors.too_many_requests",
  // A gift card line's recipient, refused (adr/0025 Ek 2026-11-03)
  "gift_card.recipient_email_invalid",
  "gift_card.text_too_long",
  "gift_card.text_invalid",
  "gift_card.text_link",
  "gift_card.sale_disabled",
  "gift_card.not_gift_line",
  "messaging.email_domain_refuses",
  // A line's add-on picks or its quantity, refused (adr/0052)
  ...ADDON_ERROR_KEYS,
  // S5: more of a product than one order may hold
  "cart.max_quantity",
  // A payment link's cart: its lines and code are fixed (adr/0051)
  LINK_CART_LOCKED,
])

export default async function CartPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await requestT()
  const [cart, query, settings, shared, wholesale] = await Promise.all([
    currentCart(),
    searchParams,
    storefrontSettings(),
    // The design's badges (adr/0049 Ek 2026-11-06)
    currentShared(),
    // A wholesaler's cart is shown without KDV, the KDV a line of its own (ADR-0068 §5)
    currentWholesale(),
  ])
  const net = cart && wholesale.active && wholesale.vatExclusive ? netTotalsOf(cart) : null
  const asked = typeof query["hata"] === "string" ? query["hata"] : null
  // A line sold out since it was added (adr/0026 Ek 2026-11-06): named as the shelf stands now
  const refused =
    asked === OUT_OF_STOCK
      ? cart
        ? outOfStockText(await cartShortLines(cart.id), t)
        : null
      : // More units asked than are for sale: the count only as a checked whole number
        asked === INSUFFICIENT_STOCK
        ? insufficientStockText(query[STOCK_COUNT_PARAM], t)
        : asked && CART_ERRORS.has(asked)
          ? t(asked)
          : null
  // A payment link's cart (adr/0051): its lines as they are, no code, no picks to edit
  const locked = lockedNoteOf(cart, t)
  const [gifts, addons, extras, paths, pictures, amounts, booking, classes, pastLimit] =
    await Promise.all([
      shopperGiftLines(cart?.id),
      // Each product's add-ons, for its lines' picks form (none, and not asked, while the shop has them off)
      locked
        ? new Map<string, StoreProductAddon[]>()
        : addonsOfProducts((cart?.items ?? []).flatMap((line) => line.product_id ?? [])),
      // Shipping before an address, the shop's cart offers, products to add (adr/0046 Ek 2026-11-05)
      cartExtras(cart, t),
      // Each line's product page (a payment link's too); gone or hidden products read as text
      productPathsOf(cart?.items ?? []),
      // Each line's picture in its small versions (the same answer as the paths)
      linePicturesOf(cart?.items ?? []),
      visitorAmounts(),
      // The dated lines' hold, for its countdown (adr/0076 §10); not asked without one
      cart && hasBookingLines(cart.items) ? cartBooking(cart.id) : Promise.resolve(null),
      // adr/0087 §3: the lines' shipping classes (the same answer as the paths)
      shippingClassesOf(cart?.items ?? []),
      // docs/24 D2-5: a foreign-currency cart past the ETGB limits (a lira cart asks nothing)
      cartPastExportLimit(cart),
    ])
  // A gift card line takes no add-ons (its product page offers none)
  const giftLines = new Set(gifts.map((gift) => gift.line_id))
  const built = withGiftLines(
    withAddonForms(
      cartLinesOf(cart, paths, pictures, net ? t("cart.line_vat_excluded") : null, localeOf(t)),
      cart ? { ...cart, items: cart.items.filter((line) => !giftLines.has(line.id)) } : null,
      addons,
      t
    ),
    gifts
  )
  const lineShipping = {
    classes,
    surcharges: settings.shipping_classes ?? [],
    threshold: settings.free_shipping_threshold,
  }
  const lines = withShippingNotes(
    withBookingRead(built, cart?.items ?? [], booking, localeOf(t)),
    cart,
    lineShipping,
    t
  )
  const hold = holdViewOf(cart?.items ?? [], booking)
  // A dated line whose places are no longer held stops the payment until it is picked again
  const bookingBlocked = lines.some((line) => line.booking?.expired)
    ? { reason: t("booking.hold_gone") }
    : null
  // A gift card is bought with money only: no card or credit field while one is in the cart
  const codes = (cart?.gift_cards ?? []).map((card) => card.code)
  const paidByCard = codes.length > 0 || Boolean(cart?.credit_line_total)
  const items = cart?.original_item_total ?? 0
  const subtotal = cart?.item_total ?? 0
  const ships = cartShips(cart?.items)
  const limitNotice = exportLimitNoticeOf(pastLimit, cart?.currency_code, t)
  return (
    <>
      {/* Once per visit to the cart, not again as its lines change (the frame tells those) */}
      {cart && (
        <TrackEvents
          events={viewCartEvents(cart)}
          sendOn={`view_cart:${cart.id}`}
          visitorAmounts={amounts}
        />
      )}
      <theme.CartPage
        t={t}
        actions={themeActions}
        view={{
          lines,
          items: formatMoney(items, localeOf(t), cart?.currency_code),
          discount: net
            ? netDiscountOf(net, localeOf(t))
            : differs(items, subtotal)
              ? formatMoney(items - subtotal, localeOf(t), cart?.currency_code)
              : null,
          subtotal: formatMoney(subtotal, localeOf(t), cart?.currency_code),
          ...(net ? { tax: taxLinesOf(net, t("cart.wholesale_note"), localeOf(t)) } : {}),
          // A link's code is the link's own, never shown to copy
          promotions: locked ? [] : codesOf(cart),
          giftCards:
            settings.features?.gift_cards && (gifts.length === 0 || codes.length > 0)
              ? codes
              : null,
          // docs/24 D2-5: left out on a lira cart, the view as before
          ...(limitNotice ? { notice: limitNotice } : {}),
          giftNotice:
            gifts.length > 0 && paidByCard ? t("gift_card.not_payable_with_credit") : null,
          credit: cart?.credit_line_total
            ? formatMoney(cart.credit_line_total, localeOf(t), cart.currency_code)
            : null,
          // Nothing to ship (adr/0076 §6): no free shipping meter, no shipping row
          freeShipping: ships
            ? freeShippingOf(
                subtotal,
                settings.free_shipping_threshold,
                t,
                allShipFree(cart?.items ?? [], classes)
              )
            : null,
          ...(ships ? {} : { ships: false }),
          error: refused,
          // A wholesaler's order under its minimum units (ADR-0068 §8): "Ödemeye geç" off
          // with the reason beside it while it is short; the backend refuses the payment itself
          checkoutBlocked: wholesaleCheckoutBlocked(cart, wholesale, t) ?? bookingBlocked,
          // The dated lines' places, held a while; "Ödemeye geç" goes off when the hold ends
          ...(hold ? { hold } : {}),
          locked,
          shipping: extras.shipping ?? null,
          offers: extras.offers ?? [],
          // Nothing to ship: no delivery promise either, as on the product page
          trust: shippedPromises(ships, shared.trust_badges),
          // A payment link's cart takes nothing more (adr/0051)
          upsell: locked ? null : (extras.upsell ?? null),
        }}
      />
    </>
  )
}
