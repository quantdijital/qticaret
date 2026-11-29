import {
  firstForeignProblem,
  intlPhone,
  type ForeignAddressField,
} from "@qticaret/ui/lib/foreign-address"
import type { OptionView } from "@qticaret/ui"

/**
 * A foreign delivery address as the cart takes it (docs/24 §3 D1): the
 * form's rules checked again on the server (the same ones the browser
 * ran), the phone in E.164, the country lower case. Medusa checks the
 * country against the cart's region; our hooks refuse a Turkish one in a
 * foreign currency (docs/24 §8.2 rule 1).
 */
export interface ForeignCartAddress {
  email: string
  first_name: string
  last_name: string
  phone: string
  address_1: string
  address_2: string
  city: string
  province: string
  postal_code: string
  country_code: string
}

type Parsed = { ok: true; value: ForeignCartAddress } | { ok: false; error: string }

const FIELDS: readonly ForeignAddressField[] = [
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

/**
 * The form read and checked; `withEmail` false: the account's address
 * book, its e-mail not asked. `countries`: the shop's countries abroad.
 */
export function foreignAddressFromForm(
  form: FormData,
  countries: readonly string[],
  withEmail = true
): Parsed {
  const read = (field: ForeignAddressField) => {
    const value = form.get(field)
    return typeof value === "string" ? value.trim() : ""
  }
  const values = Object.fromEntries(
    FIELDS.filter((field) => withEmail || field !== "email").map((field) => [field, read(field)])
  )
  const problem = firstForeignProblem(values, countries)
  if (problem) {
    return { ok: false, error: problem.error }
  }
  return {
    ok: true,
    value: {
      email: read("email"),
      first_name: read("first_name"),
      last_name: read("last_name"),
      phone: intlPhone(read("phone")) ?? "",
      address_1: read("address_1"),
      address_2: read("address_2"),
      city: read("city"),
      province: read("province"),
      postal_code: read("postal_code").toUpperCase(),
      country_code: read("country").toLowerCase(),
    },
  }
}

/**
 * The cart update: one address for delivery and the invoice. An empty
 * line goes as null, so a Turkish address's neighbourhood or province
 * stored before never stays under a foreign one.
 */
export function foreignAddressPayload(address: ForeignCartAddress) {
  const { email, ...rest } = address
  const shipping = Object.fromEntries(
    Object.entries(rest).map(([key, value]) => [key, value === "" ? null : value])
  )
  return { email, shipping_address: shipping, billing_address: shipping }
}

/**
 * The countries as the select offers them: by name in the page's language
 * (`Intl.DisplayNames`), in its alphabetical order; never Turkey (the
 * Turkish store's, in lira), an unknown code shown as itself.
 */
export function countryOptions(codes: readonly string[], locale: string): OptionView[] {
  const names = new Intl.DisplayNames([locale], { type: "region" })
  const collator = new Intl.Collator(locale)
  return [...new Set(codes.map((code) => code.toLowerCase()))]
    .filter((code) => /^[a-z]{2}$/.test(code) && code !== "tr")
    .map((code) => ({ value: code, label: names.of(code.toUpperCase()) ?? code.toUpperCase() }))
    .sort((a, b) => collator.compare(a.label, b.label))
}
