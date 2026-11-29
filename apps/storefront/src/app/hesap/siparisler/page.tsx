import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { requireCustomer } from "@/lib/account/guard"
import { requestT } from "@/lib/i18n/request"
import { robotsOnly } from "@/lib/seo/metadata"
import { accountActions } from "@/lib/theme-actions"
import { accountView, customerOrders, startingCategories } from "@/lib/views/account"
import { theme } from "@/theme"
import { routeTo } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

export async function generateMetadata(): Promise<Metadata> {
  const t = await requestT()
  return robotsOnly("noindex,nofollow", t("account.orders"))
}

const PAGE_SIZE = 10
const pagePath = (page: number, locale: RouteLocale) =>
  page > 1
    ? `${routeTo("accountOrders", locale)}?sayfa=${String(page)}`
    : routeTo("accountOrders", locale)

/** `/hesap/siparisler` (D8): every order of the customer, ten a page. */
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await requestT()
  const [customer, query] = await Promise.all([
    requireCustomer(routeTo("accountOrders", localeOf(t))),
    searchParams,
  ])
  const raw = typeof query["sayfa"] === "string" ? query["sayfa"] : "1"
  const page = /^[1-9]\d{0,3}$/.test(raw) ? Number(raw) : 1
  const { orders, count } = await customerOrders((page - 1) * PAGE_SIZE, PAGE_SIZE, t)
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE))
  if (page > pages) {
    notFound()
  }
  const categories = count === 0 ? await startingCategories() : []
  return (
    <theme.AccountPage
      t={t}
      actions={accountActions}
      view={accountView("orders", customer, t, {
        orders,
        categories,
        pagination: {
          page,
          pages,
          previous: page > 1 ? pagePath(page - 1, localeOf(t)) : null,
          next: page < pages ? pagePath(page + 1, localeOf(t)) : null,
          pagePath: Object.fromEntries(
            Array.from({ length: Math.min(pages, 50) }, (_, index) => [
              index + 1,
              pagePath(index + 1, localeOf(t)),
            ])
          ),
        },
      })}
    />
  )
}
