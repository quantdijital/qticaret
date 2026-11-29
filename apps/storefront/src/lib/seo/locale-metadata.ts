import "server-only"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { ROUTE_DEFAULT_LOCALE, isPrefixedLocale } from "@qticaret/ui/routes"
import type { PrefixedLocale, RouteLocale } from "@qticaret/ui/routes"
import { isPageComplete } from "@/lib/i18n/page-complete-server"
import { localesOf } from "@/lib/store-api/edge-locales"
import { blogPostCountIn, siteSeo } from "@/lib/store-api/requests"
import { BLOG_PAGE_SIZE, blogPageOf } from "@/lib/views/blog"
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

/** The list page a canonical names (`?sayfa=N`): the first without one, or with none. */
function listPageOf(metadata: Metadata): number {
  const canonical = metadata.alternates?.canonical
  const href = canonical instanceof URL ? canonical.href : canonical
  if (typeof href !== "string") {
    return 1
  }
  try {
    return blogPageOf(new URL(href).searchParams.get("sayfa") ?? undefined) ?? 1
  } catch {
    return 1
  }
}

/**
 * Whether `page` has something to list in `locale`: the blog index only
 * while a post is open there, and its page N only while the language has
 * that many pages (K18 pairs page N with page N; an English blog may hold
 * fewer posts). Every other page: always.
 */
async function listsIn(page: SitePage, locale: PrefixedLocale, listPage: number) {
  if (page !== "blog") {
    return true
  }
  return (await blogPostCountIn(locale)) > (listPage - 1) * BLOG_PAGE_SIZE
}

/**
 * The languages besides the default `page` is open in (docs/24 C8): turned
 * on by the shop, drawn wholly by the storefront, its design whole there,
 * and (the blog) something to list there. The design is read only for a
 * language that draws the page.
 */
async function openLanguagesOf(page: SitePage, listPage: number): Promise<PrefixedLocale[]> {
  const site = await siteSeo()
  const drawn = localesOf(site.storefront_locales).filter((locale) => isDrawnIn(locale, page))
  const whole = await Promise.all(
    drawn.map(async (locale) => {
      const [complete, lists] = await Promise.all([
        isPageComplete(locale, page === "home" ? "home" : "shell"),
        listsIn(page, locale, listPage),
      ])
      return complete && lists
    })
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
  const open = await openLanguagesOf(page, listPageOf(metadata))
  if (open.length === 0) {
    return prefixed === null ? metadata : closedMetadata(metadata, prefixed)
  }
  const xDefault = (await siteSeo()).hreflang_x_default ?? null
  return gatedMetadata(metadata, { page, locale, open, xDefault })
}
