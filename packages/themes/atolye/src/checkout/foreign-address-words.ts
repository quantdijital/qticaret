import type { Translate } from "@qticaret/ui"
import { FOREIGN_ADDRESS_MESSAGES } from "@qticaret/ui/lib/foreign-address"
import type { ForeignAddressWords } from "./ForeignAddressForm"

/** The foreign address form's words (docs/24 §3 D1); `ships`: a delivery, else the invoice's address. */
export function foreignAddressWords(
  t: Translate,
  ships: boolean,
  errors: Record<string, string>
): ForeignAddressWords {
  return {
    contact: t("checkout.contact"),
    delivery: t(ships ? "order.delivery" : "checkout.billing_address"),
    ...(ships ? {} : { deliveryNote: t("checkout.billing_address_note") }),
    email: t("checkout.email"),
    emailHint: t("checkout.email_hint"),
    phone: t("checkout.phone_intl"),
    phoneHint: t("checkout.phone_intl_hint"),
    phonePlaceholder: t("checkout.phone_intl_placeholder"),
    firstName: t("checkout.first_name"),
    lastName: t("checkout.last_name"),
    country: t("checkout.country"),
    countryPlaceholder: t("checkout.country_placeholder"),
    line1: t("checkout.address_line1"),
    line1Hint: t("checkout.address_line1_hint"),
    line2: t("checkout.address_line2"),
    city: t("checkout.city"),
    province: t("checkout.state"),
    postalCode: t("checkout.postal_code"),
    turkeyQuestion: t("checkout.turkey_question"),
    turkeyLink: t("checkout.turkey_link"),
    saved: t("checkout.saved_addresses"),
    submit: t(ships ? "checkout.to_shipping" : "checkout.to_payment"),
    saving: t("checkout.saving"),
    errors: {
      ...errors,
      ...Object.fromEntries(FOREIGN_ADDRESS_MESSAGES.map((key) => [key, t(key)])),
    },
    fallback: t("checkout.address_invalid"),
  }
}
