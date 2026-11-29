import "server-only"
import { formatMoney } from "@qticaret/ui"
import type {
  AccountPageView,
  AddressSummaryView,
  CheckoutPageView,
  CheckoutStep,
  ContractView,
  PaymentKind,
  PaymentMethodView,
  Translate,
} from "@qticaret/ui"
import {
  districtOptions,
  neighborhoodOptions,
  provinceOptions,
  selectsOf,
} from "@/lib/checkout/address"
import { RETAIL, currentWholesale } from "@/lib/account/wholesale"
import { codesOf } from "@/lib/cart/cart"
import { isPaymentLinkCart } from "@/lib/cart/payment-link"
import { addressComplete } from "@/lib/checkout/cart"
import { CREDIT_CHECKOUT } from "@/lib/checkout/pay"
import type { CheckoutAddress, CheckoutCart } from "@/lib/checkout/cart"
import {
  ageCheck,
  contracts,
  maxInstallments,
  optionPrice,
  paymentMethods,
  residencyCheck,
  shippingOptions,
} from "@/lib/checkout/options"
import type { PaymentMethods } from "@/lib/checkout/options"
import { stepPaths, stepsOf } from "./checkout-steps"
import { summaryOf, withBookingSummary } from "./checkout-summary"
import { contractViewOf } from "./contract-view"
import { cartBooking } from "@/lib/booking/store"
import { asksTravelers } from "@/lib/booking/travelers"
import type { StoreCartTravelers } from "@/lib/booking/travelers"
import { orderNoteOf } from "@/lib/checkout/order-note"
import { hasBookingLines } from "./booking"
import { displayPhone } from "./frame"
import { travelersView } from "./travelers"
import { linePicturesOf, productPathsOf } from "./line-paths"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

export { summaryOf } from "./checkout-summary"

/** The text version of the marketing consent the checkout offers (F10). */
export const MARKETING_TEXT_VERSION = "checkout-1"

export { STEP_PATHS, stepOf, stepPaths, stepsOf } from "./checkout-steps"

export function addressSummaryOf(
  email: string | null,
  address: CheckoutAddress | null
): AddressSummaryView | null {
  if (!email || !address) {
    return null
  }
  const place = [address.address_2, address.city, address.province].filter(Boolean).join(", ")
  return {
    email,
    name: [address.first_name, address.last_name].filter(Boolean).join(" "),
    lines: [address.address_1 ?? "", [place, address.postal_code].filter(Boolean).join(" ")],
    phone: address.phone ? displayPhone(address.phone) : "",
  }
}

/** The one card provider offered: the shop's first that is not down, else its first. */
export function cardProviderOf(methods: PaymentMethods): string | null {
  const up = methods.card_providers.find((id) => !methods.card_providers_down.includes(id))
  return up ?? methods.card_providers[0] ?? null
}

export function methodViews(
  methods: PaymentMethods,
  installments: number,
  t: Translate
): PaymentMethodView[] {
  const views: PaymentMethodView[] = []
  const card = cardProviderOf(methods)
  if (card) {
    views.push({
      id: card,
      kind: "card",
      label: t("checkout.pay_card"),
      detail:
        installments > 1
          ? t("checkout.pay_card_installments", { count: installments })
          : t("checkout.pay_card_single"),
      // No table here: the provider's card form lists the bank's installments once the number is in
      note: installments > 1 ? t("checkout.pay_card_installments_note") : null,
    })
  }
  if (methods.bank_transfer) {
    views.push({
      id: methods.bank_transfer.provider_id,
      kind: "bank_transfer",
      label: t("checkout.pay_bank"),
      detail: t("checkout.pay_bank_detail", {
        bank: methods.bank_transfer.bank_name,
        hours: methods.bank_transfer.deadline_hours,
      }),
    })
  }
  if (methods.cash_on_delivery) {
    views.push({
      id: methods.cash_on_delivery.provider_id,
      kind: "cash_on_delivery",
      label: t("checkout.pay_cod"),
      detail: t("checkout.pay_cod_detail", {
        fee: formatMoney(methods.cash_on_delivery.fee, localeOf(t)),
      }),
    })
  }
  return views
}

/** The payment step's offer: ways to pay, their contracts, an age to declare. */
/** Nothing left to pay (F4.8): the gift cards' way, alone. */
const creditView = (t: Translate): PaymentMethodView => ({
  id: CREDIT_CHECKOUT,
  kind: "credit",
  label: t("checkout.pay_credit"),
  detail: t("checkout.pay_credit_detail"),
})

async function paymentStep(cart: CheckoutCart, t: Translate) {
  const nothingDue = cart.total === 0
  const [methods, installments, age, residency] = await Promise.all([
    nothingDue ? null : paymentMethods(cart.id),
    nothingDue ? 0 : maxInstallments(cart.id),
    ageCheck(cart.id),
    residencyCheck(cart.id, cart.currency_code),
  ])
  const views = methods ? methodViews(methods, installments, t) : [creditView(t)]
  const kinds = [...new Set(views.map((view) => view.kind))]
  // In the request's language where the shop approved its text (docs/24 E1)
  const texts = await Promise.all(
    kinds.map(async (kind) =>
      (await contracts(cart.id, kind, localeOf(t))).map((contract) => contractViewOf(contract, t))
    )
  )
  const byKind: Partial<Record<PaymentKind, ContractView[]>> = Object.fromEntries(
    kinds.map((kind, index) => [kind, texts[index] ?? []])
  )
  return {
    paymentMethods: views,
    contracts: byKind,
    ageLimit: age.required && !age.declared ? age.min_age : null,
    // docs/24 D1-6: asked every time, so a declaration that sent the cart to lira can change
    ...(residency.asked ? { residencyAsked: true } : {}),
  }
}

/** What a signed-in customer's account already knows, for an empty address form. */
export interface CustomerDefaults {
  email: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  /** The newest address in the customer's book. */
  address: CheckoutAddress | null
}

type Billing = AccountPageView["billing"]

/** Who the invoice goes to (F8): the account's billing profile, or the delivery name. */
export function invoiceNoteOf(
  t: Translate,
  signedIn: boolean,
  billing: Billing
): NonNullable<CheckoutPageView["invoice"]> {
  if (!signedIn) {
    return {
      text: t("checkout.invoice_guest"),
      link: {
        label: t("checkout.invoice_sign_in"),
        path: `${routeTo("accountLogin", localeOf(t))}?sonra=${encodeURIComponent(routeTo("checkout", localeOf(t)))}`,
      },
    }
  }
  const change = {
    label: t("checkout.invoice_change"),
    path: `${routeTo("accountProfile", localeOf(t))}#fatura`,
  }
  if (!billing) {
    return {
      text: t("checkout.invoice_default"),
      link: { ...change, label: t("checkout.invoice_add") },
    }
  }
  return {
    text:
      billing.type === "corporate"
        ? t("checkout.invoice_corporate", {
            name: billing.legalName,
            office: billing.taxOffice,
            tax: billing.taxIdMasked ?? "",
          })
        : t("checkout.invoice_individual", { name: billing.legalName }),
    link: change,
  }
}

export async function checkoutView(
  cart: CheckoutCart,
  step: CheckoutStep,
  error: string | null,
  t: Translate,
  customer: CustomerDefaults | null = null,
  billing: Billing = null,
  travelers: StoreCartTravelers | null = null
): Promise<CheckoutPageView> {
  const address = cart.shipping_address
  // An empty form starts from the customer's newest saved address
  // (a cart Medusa gave the customer may carry an empty address object)
  const known = address?.province ? address : (customer?.address ?? address ?? null)
  const selects = known ? await selectsOf(known) : { province: "", district: "", neighborhood: "" }
  const complete = addressComplete(cart)
  const chosen = cart.shipping_methods[0] ?? null
  // Nothing to ship (adr/0076 §6): no carriers to offer, the payment opens once the address is in
  const steps = stepsOf(cart, asksTravelers(travelers) ? travelers : null)
  const ships = steps.includes("shipping")
  const [
    provinces,
    districts,
    neighborhoods,
    options,
    payment,
    paths,
    pictures,
    wholesale,
    booking,
  ] = await Promise.all([
    provinceOptions(),
    selects.province ? districtOptions(selects.province) : [],
    selects.district ? neighborhoodOptions(selects.district) : [],
    complete && ships ? shippingOptions(cart.id) : [],
    complete && (chosen || !ships)
      ? paymentStep(cart, t)
      : { paymentMethods: [], contracts: {}, ageLimit: null },
    productPathsOf(cart.items),
    linePicturesOf(cart.items),
    // A wholesaler's basket is without KDV, the KDV a line of its own (ADR-0068 §5)
    customer ? currentWholesale() : RETAIL,
    // The dated lines' hold, for its countdown (adr/0076 §10); not asked without one
    hasBookingLines(cart.items) ? cartBooking(cart.id) : null,
  ])
  return {
    step,
    steps,
    travelers: travelersView(cart.items, travelers, t),
    address: {
      values: {
        email: cart.email ?? customer?.email ?? "",
        phone: displayPhone(known?.phone ?? customer?.phone ?? ""),
        first_name: known?.first_name ?? customer?.first_name ?? "",
        last_name: known?.last_name ?? customer?.last_name ?? "",
        ...selects,
        address_1: known?.address_1 ?? "",
      },
      provinces,
      districts,
      neighborhoods,
    },
    addressSummary: complete ? addressSummaryOf(cart.email, address) : null,
    shippingOptions: options.map((option) => {
      const price = optionPrice(option)
      return {
        id: option.id,
        name: option.name,
        price:
          price === null
            ? t("checkout.price_unknown")
            : price > 0
              ? formatMoney(price, localeOf(t), cart.currency_code)
              : t("checkout.free"),
        detail: option.type?.description ?? null,
      }
    }),
    shippingSelected: chosen?.shipping_option_id ?? null,
    shippingSummary: chosen
      ? `${chosen.name} · ${chosen.total > 0 ? formatMoney(chosen.total, localeOf(t), cart.currency_code) : t("checkout.free")}`
      : null,
    ...payment,
    marketingVersion: MARKETING_TEXT_VERSION,
    orderNote: orderNoteOf(cart.metadata),
    summary: withBookingSummary(
      summaryOf(cart, t, paths, pictures, wholesale.active && wholesale.vatExclusive),
      cart.items,
      booking,
      t
    ),
    // A payment link's cart keeps the code it was made with (adr/0051): no field
    promotions: isPaymentLinkCart(cart.metadata) ? null : codesOf(cart),
    error,
    editPaths: stepPaths(localeOf(t)),
    invoice: invoiceNoteOf(t, customer !== null, billing),
  }
}
