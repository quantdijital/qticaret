import "server-only"
import type { AccountPageView, ForeignAddressStepView } from "@qticaret/ui"
import { ROUTE_DEFAULT_LOCALE, routeTo } from "@qticaret/ui/routes"
import type { CustomerAddress, StoreCustomer } from "@/lib/account/auth"
import { countryOptions } from "@/lib/checkout/foreign-address"
import { regionCountries } from "@/lib/store-api/market"
import type { Market } from "@/lib/store-api/market"
import { savedForeignAddresses } from "./saved-foreign"

type Book = AccountPageView["addresses"]

/**
 * The address book abroad (docs/24 §3 D1): on a page abroad while the
 * shop sells there, the foreign form for one more address (the
 * international region's countries, never Turkey; a Turkish address is
 * the Turkish page's) and each saved foreign address's values for its
 * edit form, its card in the foreign way (country by name). Null
 * elsewhere, or with no country to offer: the Turkish book, as before.
 */
export async function foreignBookOf(
  market: Pick<Market, "international" | "regionId">,
  customer: Pick<StoreCustomer, "email" | "first_name" | "last_name" | "phone">,
  addresses: readonly CustomerAddress[],
  turkish: Book,
  locale: string
): Promise<{ foreignAddress: ForeignAddressStepView; addresses: Book } | null> {
  if (!market.international) {
    return null
  }
  const codes = await regionCountries(market.regionId)
  const countries = countryOptions(codes, locale)
  if (countries.length === 0) {
    return null
  }
  const foreign = new Map(
    savedForeignAddresses(addresses, codes, locale).map((saved) => [saved.id, saved])
  )
  return {
    foreignAddress: {
      values: {
        email: customer.email,
        phone: customer.phone ?? "",
        first_name: customer.first_name ?? "",
        last_name: customer.last_name ?? "",
        country: "",
        address_1: "",
        address_2: "",
        city: "",
        province: "",
        postal_code: "",
      },
      countries,
      turkeyPath: routeTo("accountAddresses", ROUTE_DEFAULT_LOCALE),
    },
    addresses: turkish.map((card) => {
      const saved = foreign.get(card.id)
      return saved
        ? { id: card.id, name: saved.name, lines: saved.lines, foreign: saved.values }
        : card
    }),
  }
}
