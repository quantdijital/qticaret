import "server-only"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { ROUTE_DEFAULT_LOCALE, isPrefixedLocale } from "@qticaret/ui/routes"
import type { PrefixedLocale, RouteLocale } from "@qticaret/ui/routes"
import { isPageComplete } from "@/lib/i18n/page-complete-server"
import { localesOf } from "@/lib/store-api/edge-locales"
import { siteSeo } from "@/lib/store-api/requests"
import { closedMetadata, gatedMetadata, isDrawnIn } from "./locale-gate"
import type { SitePage } from "./locale-gate"
import { LOCALE_HEADER } from "./locale-prefix"

/**
 * The prefixed language this page is drawn in (`/en/...`, docs/24 B-2), as
 * the proxy set it; null for the default language. Only the proxy sets the
 * header, after deleting the visitor's (`proxy.ts`).
 */
export async function requestPrefixedLocale(): Promise<PrefixedLocale | null> {
  const value = (await headers()).get(LOCALE_HEADER) ?? ""
  return isPrefixedLocale(value) ? value : null
}

/**
 * The languages besides the default `page` is open in (docs/24 C8): turned
 * on by the shop, drawn wholly by the storefront, its design whole there.
 * The design is read only for a language that draws the page.
 */
async function openLanguagesOf(page: SitePage): Promise<PrefixedLocale[]> {
  const site = await siteSeo()
  const drawn = localesOf(site.storefront_locales).filter((locale) => isDrawnIn(locale, page))
  const whole = await Promise.all(
    drawn.map((locale) => isPageComplete(locale, page === "home" ? "home" : "shell"))
  )
  return drawn.filter((_, index) => whole[index])
}

/**
 * A page's metadata as the request's language and the index gate allow
 * (docs/24 C8). `page` names one of the storefront's own pages: the gate
 * gives its default-language page the hreflang of its open versions (the
 * only change to it) and an open version its own canonical and the set;
 * a closed version keeps phase B's `noindex,follow` without canonical. No
 * `page` (the legal texts, Turkish until phase E): always closed under a
 * prefix, unchanged otherwise.
 */
export async function localeMetadata(metadata: Metadata, page?: SitePage): Promise<Metadata> {
  const prefixed = await requestPrefixedLocale()
  const locale: RouteLocale = prefixed ?? ROUTE_DEFAULT_LOCALE
  if (!page) {
    return prefixed === null ? metadata : closedMetadata(metadata, prefixed)
  }
  const open = await openLanguagesOf(page)
  if (open.length === 0) {
    return prefixed === null ? metadata : closedMetadata(metadata, prefixed)
  }
  const xDefault = (await siteSeo()).hreflang_x_default ?? null
  return gatedMetadata(metadata, { page, locale, open, xDefault })
}
