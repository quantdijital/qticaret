import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { currentCustomer, customerAddresses } from "@/lib/account/auth"
import { shippingInfoEvents } from "@/lib/analytics/cart-payloads"
import { checkoutEvents } from "@/lib/analytics/payloads"
import { TrackEvents } from "@/lib/analytics/TrackEvents"
import { visitorAmounts } from "@/lib/analytics/tags"
import { asksTravelers, cartTravelers } from "@/lib/booking/travelers"
import { shopperGiftLines } from "@/lib/cart/gift"
import { OUT_OF_STOCK, cartShortLines } from "@/lib/cart/stock"
import { checkoutCart } from "@/lib/checkout/cart"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { checkoutActions } from "@/lib/theme-actions"
import { billingOf } from "@/lib/views/account"
import { hasBookingLines } from "@/lib/views/booking"
import { checkoutView, stepOf } from "@/lib/views/checkout"
import { withForeignAddress } from "@/lib/views/checkout-foreign"
import { exportLimitNoticeOf, joinNotices, marketNoticeOf } from "@/lib/views/market-notice"
import { cartPastExportLimit } from "@/lib/cart/export-limit"
import { requestMarket } from "@/lib/store-api/market"
import { theme } from "@/theme"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

// docs/13 §7: checkout pages are noindex,nofollow (backend `system_pages`)
export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("checkout.title"))
}

// The step's own refusals, a code that would not come off the summary, a card form gone stale
const RETURN_ERRORS = new Set([
  "checkout.failed",
  "cart.shipping_changed",
  "legal.version_changed",
  "cart.update_failed",
  "cart.payment_link_locked",
  "payments.cart_changed",
])

/**
 * `/odeme` (D7): address, shipping and payment for the shopper's cart.
 * `?adim=adres|kargo|katilimcilar` reopens an earlier step; a step past the first one
 * missing is never shown. An empty or ordered cart goes back to `/sepet`.
 */
export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await requestT()
  const [cart, query, customer] = await Promise.all([
    checkoutCart(),
    searchParams,
    currentCustomer(),
  ])
  if (!cart || cart.items.length === 0) {
    redirect(routeTo("cart", localeOf(t)))
  }
  const asked = typeof query["adim"] === "string" ? query["adim"] : undefined
  const failed = typeof query["hata"] === "string" ? query["hata"] : null
  const error = failed && RETURN_ERRORS.has(failed) ? t(failed) : null
  const [[saved], billing, gifts, short, amounts, travelers, market, pastLimit] = await Promise.all(
    [
      customer ? customerAddresses() : Promise.resolve([]),
      customer ? billingOf() : Promise.resolve(null),
      shopperGiftLines(cart.id),
      cartShortLines(cart.id),
      visitorAmounts(),
      // A dated line's departure may ask for its travelers (adr/0076 Ek D6b)
      hasBookingLines(cart.items) ? cartTravelers(cart.id) : Promise.resolve(null),
      requestMarket(),
      // docs/24 D2-5: a foreign-currency cart past the ETGB limits (a lira cart asks nothing)
      cartPastExportLimit(cart),
    ]
  )
  // A unit another order took since it was put in the cart: seen in the cart, before paying
  // (adr/0026 Ek 2026-11-06); the payment's start checks again
  if (short.length > 0) {
    redirect(`${routeTo("cart", localeOf(t))}?hata=${OUT_OF_STOCK}`)
  }
  // A gift card waits for its recipient, and is never paid with a card or credit (adr/0025 Ek 2026-11-03)
  const unnamed = gifts.some((gift) => gift.recipient === null)
  const defaults = customer ? { ...customer, address: saved ?? null } : null
  const drawn = await checkoutView(
    cart,
    stepOf(cart, asked, asksTravelers(travelers) ? travelers : null),
    error ?? (unnamed ? t("gift_card.recipient_required") : null),
    t,
    defaults,
    billing,
    travelers
  )
  // docs/24 §3 D1: a page abroad while the shop sells there asks for a foreign address
  const view = await withForeignAddress(drawn, cart, market, t, defaults)
  // A gift line is never paid with credit. Cash on delivery is the backend's to offer: for a
  // payment link's cart only when the shop allows it (adr/0051), absent from the methods otherwise
  const paid =
    gifts.length > 0
      ? {
          ...view,
          paymentMethods: view.paymentMethods.filter((method) => method.kind !== "credit"),
        }
      : view
  // docs/24 D1-5: a cart gone to lira for a Turkish address, or a foreign one's customs, said
  // docs/24 D2-5: and a foreign-currency cart past the ETGB limits, warned
  const marketNotice = joinNotices(
    marketNoticeOf(market, cart.currency_code, t),
    exportLimitNoticeOf(pastLimit, cart.currency_code, t)
  )
  const shown = marketNotice
    ? {
        ...paid,
        summary: { ...paid.summary, notice: joinNotices(paid.summary.notice, marketNotice) },
      }
    : paid
  const measured = checkoutEvents(cart)
  // The shipping chosen shows as the payment step: once per cart and option
  const shipping = shown.step === "payment" ? shippingInfoEvents(cart) : []
  const option = cart.shipping_methods[0]?.shipping_option_id ?? "none"
  return (
    <>
      <TrackEvents
        events={measured.events}
        context={measured.context}
        once={`begin_checkout:${cart.id}`}
        visitorAmounts={amounts}
      />
      <TrackEvents
        events={shipping}
        once={`add_shipping_info:${cart.id}:${option}`}
        visitorAmounts={amounts}
      />
      <theme.CheckoutPage view={shown} t={t} actions={checkoutActions} />
    </>
  )
}
