import type { Metadata } from "next"
import { customerAddresses } from "@/lib/account/auth"
import { provinceOptions } from "@/lib/checkout/address"
import { requireCustomer } from "@/lib/account/guard"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { accountActions } from "@/lib/theme-actions"
import { accountView } from "@/lib/views/account"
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
 * more; the newest fills the next checkout.
 */
export default async function AddressesPage() {
  const t = await requestT()
  const customer = await requireCustomer(routeTo("accountAddresses", localeOf(t)))
  const [addresses, provinces] = await Promise.all([customerAddresses(), provinceOptions()])
  return (
    <theme.AccountPage
      t={t}
      actions={accountActions}
      view={accountView("addresses", customer, t, {
        addresses: addresses.flatMap((address) => {
          const summary = addressSummaryOf(customer.email, address)
          return summary
            ? [{ id: address.id, name: summary.name, lines: [...summary.lines, summary.phone] }]
            : []
        }),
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
      })}
    />
  )
}
