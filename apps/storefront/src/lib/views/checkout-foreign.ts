import "server-only"
import type {
  AddressSummaryView,
  CheckoutPageView,
  ForeignAddressValues,
  Translate,
} from "@qticaret/ui"
import { ROUTE_DEFAULT_LOCALE, routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"
import { isPaymentLinkCart } from "@/lib/cart/payment-link"
import type { CheckoutAddress, CheckoutCart } from "@/lib/checkout/cart"
import { countryOptions } from "@/lib/checkout/foreign-address"
import { regionCountries } from "@/lib/store-api/market"
import type { Market } from "@/lib/store-api/market"
import type { CustomerAddress } from "@/lib/account/auth"
import type { CustomerDefaults } from "./checkout"
import { savedForeignAddresses } from "./saved-foreign"

const isForeign = (address: CheckoutAddress | null | undefined): address is CheckoutAddress =>
  Boolean(address?.country_code && address.country_code.toLowerCase() !== "tr")

/** Whether the checkout asks for a foreign address: a page abroad while the shop sells there. */
export function asksForeignAddress(
  market: Pick<Market, "international">,
  cart: Pick<CheckoutCart, "metadata">
): boolean {
  // A payment link's cart is the shop's, in the region it was made in (adr/0051): never moved
  return market.international && !isPaymentLinkCart(cart.metadata)
}

/** The form's values: the cart's foreign address, else the account's newest foreign one. */
export function foreignValuesOf(
  cart: Pick<CheckoutCart, "email" | "shipping_address">,
  customer: CustomerDefaults | null
): ForeignAddressValues {
  const known = isForeign(cart.shipping_address)
    ? cart.shipping_address
    : isForeign(customer?.address)
      ? customer.address
      : null
  return {
    email: cart.email ?? customer?.email ?? "",
    phone: known?.phone ?? "",
    first_name: known?.first_name ?? customer?.first_name ?? "",
    last_name: known?.last_name ?? customer?.last_name ?? "",
    country: known?.country_code?.toLowerCase() ?? "",
    address_1: known?.address_1 ?? "",
    address_2: known?.address_2 ?? "",
    city: known?.city ?? "",
    province: known?.province ?? "",
    postal_code: known?.postal_code ?? "",
  }
}

/** A foreign address in words: its lines, the city with its code, the country by name. */
export function foreignSummaryOf(
  summary: AddressSummaryView,
  address: CheckoutAddress,
  locale: string
): AddressSummaryView {
  const country = new Intl.DisplayNames([locale], { type: "region" }).of(
    (address.country_code ?? "").toUpperCase()
  )
  return {
    ...summary,
    lines: [
      [address.address_1, address.address_2].filter(Boolean).join(", "),
      [address.city, address.province, address.postal_code].filter(Boolean).join(" "),
      country ?? "",
    ],
    phone: address.phone ?? "",
  }
}

/**
 * The checkout's view with the foreign address form (docs/24 §3 D1) on a
 * page abroad while the shop sells there: the region's countries by name,
 * the Turkish store's checkout for a delivery in Turkey, no Turkish
 * invoice profile (its ID numbers are a Turkish buyer's). Elsewhere, or
 * with no country to offer, the view as it came: the Turkish form.
 */
export async function withForeignAddress(
  view: CheckoutPageView,
  cart: CheckoutCart,
  market: Market,
  t: Translate,
  customer: CustomerDefaults | null,
  book: readonly CustomerAddress[] = []
): Promise<CheckoutPageView> {
  if (!asksForeignAddress(market, cart)) {
    return view
  }
  const locale = localeOf(t)
  const codes = await regionCountries(market.regionId)
  const countries = countryOptions(codes, locale)
  if (countries.length === 0) {
    return view
  }
  // The account's foreign addresses to pick from (never a Turkish one: that is the lira store's)
  const saved = savedForeignAddresses(book, codes, locale)
  const address = cart.shipping_address
  return {
    ...view,
    address: {
      ...view.address,
      foreign: {
        values: foreignValuesOf(cart, customer),
        countries,
        turkeyPath: routeTo("checkout", ROUTE_DEFAULT_LOCALE),
        ...(saved.length > 0 ? { saved } : {}),
      },
    },
    addressSummary:
      view.addressSummary && isForeign(address)
        ? foreignSummaryOf(view.addressSummary, address, locale)
        : view.addressSummary,
    invoice: null,
  }
}
