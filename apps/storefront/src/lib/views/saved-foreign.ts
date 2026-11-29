import type { ForeignAddressValues, SavedForeignAddressView } from "@qticaret/ui"
import type { CustomerAddress } from "@/lib/account/auth"

/**
 * The customer's saved foreign addresses the page abroad may offer (docs/24
 * §3 D1): only those in `countries` (the international region's), never a
 * Turkish one (a Turkish delivery is the Turkish store's, in lira); each
 * with its card's words (lines, the country by name in `locale`, the
 * phone) and the form's values. The e-mail is left empty: an address
 * carries none, the form keeps the one typed.
 */
export function savedForeignAddresses(
  addresses: readonly CustomerAddress[],
  countries: readonly string[],
  locale: string
): SavedForeignAddressView[] {
  const names = new Intl.DisplayNames([locale], { type: "region" })
  return addresses.flatMap((address) => {
    const country = (address.country_code ?? "").toLowerCase()
    if (country === "" || country === "tr" || !countries.includes(country)) {
      return []
    }
    const values: ForeignAddressValues = {
      email: "",
      phone: address.phone ?? "",
      first_name: address.first_name ?? "",
      last_name: address.last_name ?? "",
      country,
      address_1: address.address_1 ?? "",
      address_2: address.address_2 ?? "",
      city: address.city ?? "",
      province: address.province ?? "",
      postal_code: address.postal_code ?? "",
    }
    const lines = [
      [values.address_1, values.address_2].filter(Boolean).join(", "),
      [values.city, values.province, values.postal_code].filter(Boolean).join(" "),
      names.of(country.toUpperCase()) ?? country.toUpperCase(),
      values.phone,
    ].filter(Boolean)
    return [
      {
        id: address.id,
        name: [values.first_name, values.last_name].filter(Boolean).join(" "),
        lines,
        values,
      },
    ]
  })
}
