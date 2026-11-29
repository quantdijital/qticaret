import type { Metadata } from "next"
import { customerAddresses } from "@/lib/account/auth"
import { provinceOptions } from "@/lib/checkout/address"
import { requireCustomer } from "@/lib/account/guard"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { requestMarket } from "@/lib/store-api/market"
import { accountActions } from "@/lib/theme-actions"
import { accountView } from "@/lib/views/account"
import { foreignBookOf } from "@/lib/views/account-foreign"
import { addressSummaryOf } from "@/lib/views/checkout"
import { theme } from "@/theme"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("account.addresses"))
}

/**
 * `/hesap/adresler` (D8): the addresses checkout saved, and a form for one
 * more; the newest fills the next checkout. On a page abroad while the
 * shop sells there, the form is the foreign one and a saved foreign
 * address can be changed (docs/24 §3 D1).
 */
export default async function AddressesPage() {
  const t = await requestT()
  const locale = localeOf(t)
  const customer = await requireCustomer(routeTo("accountAddresses", locale))
  const [addresses, provinces, market] = await Promise.all([
    customerAddresses(),
    provinceOptions(),
    requestMarket(),
  ])
  const cards = addresses.flatMap((address) => {
    const summary = addressSummaryOf(customer.email, address)
    return summary
      ? [{ id: address.id, name: summary.name, lines: [...summary.lines, summary.phone] }]
      : []
  })
  const abroad = await foreignBookOf(market, customer, addresses, cards, locale)
  return (
    <theme.AccountPage
      t={t}
      actions={accountActions}
      view={accountView("addresses", customer, t, {
        addresses: abroad?.addresses ?? cards,
        newAddress: {
          values: {
            email: customer.email,
            phone: "",
            first_name: customer.first_name ?? "",
            last_name: customer.last_name ?? "",
            province: "",
            district: "",
            neighborhood: "",
            address_1: "",
          },
          provinces,
          districts: [],
          neighborhoods: [],
        },
        ...(abroad ? { foreignAddress: abroad.foreignAddress } : {}),
      })}
    />
  )
}
