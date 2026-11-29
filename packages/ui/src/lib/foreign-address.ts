/**
 * A foreign delivery address's rules (docs/24 §3 D1), one set for the
 * form's own first look in the browser and the storefront's action that
 * checks again: the country one of the shop's abroad, a phone with its
 * country code, a postal code of the country's length. No Turkish list,
 * no ID number: the address is the shopper's as typed.
 */

export type ForeignAddressField =
  | "email"
  | "phone"
  | "first_name"
  | "last_name"
  | "country"
  | "address_1"
  | "address_2"
  | "city"
  | "province"
  | "postal_code"

/** The fields in the form's order: the first one wrong takes the focus. */
export const FOREIGN_ADDRESS_FIELDS: readonly ForeignAddressField[] = [
  "email",
  "phone",
  "first_name",
  "last_name",
  "country",
  "address_1",
  "address_2",
  "city",
  "province",
  "postal_code",
]

/** Each field's refusal, as a message key. */
export const FOREIGN_ADDRESS_ERRORS: Record<ForeignAddressField, string> = {
  email: "checkout.email_invalid",
  phone: "checkout.phone_intl_invalid",
  first_name: "checkout.name_required",
  last_name: "checkout.name_required",
  country: "checkout.country_required",
  address_1: "checkout.street_required",
  address_2: "checkout.address_invalid",
  city: "checkout.city_required",
  province: "checkout.address_invalid",
  postal_code: "checkout.postal_code_invalid",
}

/** The most each typed field takes (the payment providers' own limits). */
export const FOREIGN_ADDRESS_MAX = {
  name: 60,
  address_1: 200,
  address_2: 200,
  city: 60,
  province: 60,
  postal_code: 10,
} as const

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const INTL_PHONE = /^\+[1-9]\d{6,14}$/

/** "+44 20 7946 0958" or "0044…" as E.164 ("+442079460958"); null without a country code. */
export function intlPhone(value: string): string | null {
  const compact = value.replace(/[\s().-]/g, "").replace(/^00/, "+")
  return INTL_PHONE.test(compact) ? compact : null
}

/** Places that use no postal code: the field may stay empty there. */
const NO_POSTAL_CODE = new Set(["ae", "ag", "bs", "bz", "fj", "gh", "hk", "mo", "qa", "ye", "zw"])

/** A country's postal code length in letters and digits (spaces and hyphens not counted). */
const POSTAL_LENGTH: Record<string, readonly [number, number]> = {
  at: [4, 4],
  au: [4, 4],
  be: [4, 4],
  ch: [4, 4],
  dk: [4, 4],
  no: [4, 4],
  de: [5, 5],
  es: [5, 5],
  fi: [5, 5],
  fr: [5, 5],
  gr: [5, 5],
  it: [5, 5],
  se: [5, 5],
  us: [5, 9],
  gb: [5, 7],
  nl: [6, 6],
  ca: [6, 6],
  pl: [5, 5],
  pt: [7, 7],
  ie: [7, 7],
  jp: [7, 7],
}

/** Whether the country asks for a postal code at all. */
export const asksPostalCode = (country: string): boolean =>
  !NO_POSTAL_CODE.has(country.toLowerCase())

/**
 * A simple look at a postal code: letters, digits, spaces and hyphens,
 * of the country's length where it is known (2 to 10 elsewhere). Empty
 * only where the country has none.
 */
export function postalCodeFits(country: string, code: string): boolean {
  const value = code.trim()
  if (value === "") {
    return !asksPostalCode(country)
  }
  if (
    value.length > FOREIGN_ADDRESS_MAX.postal_code ||
    !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(value)
  ) {
    return false
  }
  const length = value.replace(/[\s-]/g, "").length
  const [min, max] = POSTAL_LENGTH[country.toLowerCase()] ?? [2, 10]
  return length >= min && length <= max
}

/**
 * A control or format character (a NUL, a line break, a zero-width
 * space): none belongs in an address line, and a payment provider or a
 * shipping label would print it as it is.
 */
export const CONTROL_CHARACTER = /[\p{Cc}\p{Cf}]/u

/**
 * The first field the action would refuse and its message key; null when
 * it would take them all. A field the form does not send (the account's
 * e-mail) is not judged. `countries`: the codes the shop ships to abroad.
 */
export function firstForeignProblem(
  values: Partial<Record<ForeignAddressField, string>>,
  countries: readonly string[]
): { field: ForeignAddressField; error: string } | null {
  const value = (field: ForeignAddressField) => (values[field] ?? "").trim()
  const country = value("country").toLowerCase()
  const name = (field: ForeignAddressField) =>
    value(field).length > 0 && value(field).length <= FOREIGN_ADDRESS_MAX.name
  const checks: Record<ForeignAddressField, boolean> = {
    email: EMAIL.test(value("email")) && value("email").length <= 254,
    phone: intlPhone(value("phone")) !== null,
    first_name: name("first_name"),
    last_name: name("last_name"),
    country: country !== "tr" && countries.includes(country),
    address_1:
      value("address_1").length >= 3 && value("address_1").length <= FOREIGN_ADDRESS_MAX.address_1,
    address_2: value("address_2").length <= FOREIGN_ADDRESS_MAX.address_2,
    city: value("city").length > 0 && value("city").length <= FOREIGN_ADDRESS_MAX.city,
    province: value("province").length <= FOREIGN_ADDRESS_MAX.province,
    postal_code: postalCodeFits(country, value("postal_code")),
  }
  const failed = FOREIGN_ADDRESS_FIELDS.find(
    (field) => field in values && (!checks[field] || CONTROL_CHARACTER.test(value(field)))
  )
  return failed ? { field: failed, error: FOREIGN_ADDRESS_ERRORS[failed] } : null
}

/** Where a refusal belongs: the field its message sits under (the action's keys too). */
export const FOREIGN_FIELD_OF_ERROR: Record<string, ForeignAddressField> = {
  "checkout.email_invalid": "email",
  "cart.email_required": "email",
  "messaging.email_domain_refuses": "email",
  "checkout.phone_intl_invalid": "phone",
  "cart.phone_required": "phone",
  "checkout.name_required": "first_name",
  "checkout.country_required": "country",
  "international.turkey_address_in_lira": "country",
  "checkout.street_required": "address_1",
  "cart.address_required": "address_1",
  "checkout.city_required": "city",
  "checkout.postal_code_invalid": "postal_code",
}

/** The message keys the foreign form may show. */
export const FOREIGN_ADDRESS_MESSAGES: readonly string[] = [
  ...new Set([
    ...Object.values(FOREIGN_ADDRESS_ERRORS),
    ...Object.keys(FOREIGN_FIELD_OF_ERROR),
    "checkout.failed",
    "checkout.address_save_again",
  ]),
]
