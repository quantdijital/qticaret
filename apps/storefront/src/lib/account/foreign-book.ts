import { foreignAddressFromForm } from "@/lib/checkout/foreign-address"
import type { CustomerAddress } from "./auth"

/** A saved address's id as Medusa makes them; anything else is no address of the book. */
const ADDRESS_ID = /^cuaddr_[0-9A-Za-z]{10,64}$/

type Parsed =
  | { ok: true; id: string | null; address: Omit<CustomerAddress, "id"> }
  | { ok: false; error: string }

/**
 * A foreign address for the customer's book (docs/24 §3 D1), read from
 * the account's form: the checkout's own rules (`firstForeignProblem`:
 * one of `countries`, never Turkey, a phone with its country code, the
 * country's postal code, no control characters), without the e-mail (the
 * account's). `id`: a saved address to change, else one more. An empty
 * line goes as null, so nothing of a Turkish address stays under it.
 */
export function foreignBookAddressFromForm(form: FormData, countries: readonly string[]): Parsed {
  const rawId = form.get("id")
  const id = typeof rawId === "string" && rawId !== "" ? rawId : null
  if (id !== null && !ADDRESS_ID.test(id)) {
    return { ok: false, error: "checkout.address_invalid" }
  }
  const parsed = foreignAddressFromForm(form, countries, false)
  if (!parsed.ok) {
    return parsed
  }
  const address = parsed.value
  const orNull = (value: string) => (value === "" ? null : value)
  return {
    ok: true,
    id,
    address: {
      first_name: address.first_name,
      last_name: address.last_name,
      phone: address.phone,
      address_1: address.address_1,
      address_2: orNull(address.address_2),
      city: address.city,
      province: orNull(address.province),
      postal_code: orNull(address.postal_code),
      country_code: address.country_code,
    },
  }
}
