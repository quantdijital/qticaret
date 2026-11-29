import type { Metadata } from "next"
import type { Resolution } from "@qticaret/types"
import { notFound, permanentRedirect, redirect } from "next/navigation"
import { requestT } from "@/lib/i18n/request"
import { requestPrefixedLocale } from "@/lib/seo/locale-metadata"
import { isDrawnIn } from "@/lib/seo/locale-gate"
import { prefixedLocation } from "@/lib/seo/locale-records"
import { metadataOf } from "@/lib/seo/metadata"
import { resolvePath } from "@/lib/store-api/requests"
import { pagedSeo } from "@/lib/seo/paging"
import { PopupPage } from "@/components/PopupPage"
import { blogPageOf } from "@/lib/views/blog"
import { collectionsOn } from "@/lib/views/collections-on"
import { popupPageOfEntity } from "@/lib/views/popups"
import { EntityScreen } from "@/screens/entity"
import { requestedUrl } from "@/screens/url"

interface CatchAllProps {
  params: Promise<{ path: string[] }>
}

/**
 * Next's own address space (`/_next/static/<no such file>`): Next falls back
 * to this page when no build file lives there, often without the proxy (its
 * matcher skips `_next/static`). Nothing of the shop's lives under `/_next`:
 * a 404 asked of no backend (adr/0053 Ek 2026-11-15). Read from the route's
 * own segments, not the proxy's `x-qt-url`, which a skipped proxy never set.
 */
const isNextOwnPath = async (params: CatchAllProps["params"]) => (await params).path[0] === "_next"

const notFoundMetadata = async (): Promise<Metadata> => ({
  title: { absolute: (await requestT())("not_found.title") },
  robots: "noindex,follow",
})

async function resolution(): Promise<{ url: URL; page: Resolution }> {
  const url = await requestedUrl()
  // Drawn under a prefixed language (docs/24 C8): its own registry answers (`resolvePath` reads
  // in the request's language) and only a kind the storefront draws wholly there is a page
  // (the backend's gate agrees: `LOCALIZED_PAGE_KINDS`), never the Turkish registry's answer
  const locale = await requestPrefixedLocale()
  const page = await resolvePath(`${url.pathname}${url.search}`)
  if (locale !== null && page.type === "entity" && !isDrawnIn(locale, page.entity_type)) {
    return { url, page: { type: "not_found", path: null } }
  }
  return { url, page }
}

export async function generateMetadata({ params }: CatchAllProps): Promise<Metadata> {
  const t = await requestT()
  if (await isNextOwnPath(params)) {
    return notFoundMetadata()
  }
  const { url, page } = await resolution()
  // Collections off: a resolve answer cached across the change gets the not-found page's noindex
  if (
    page.type === "entity" &&
    page.entity_type === "product_collection" &&
    !(await collectionsOn())
  ) {
    return notFoundMetadata()
  }
  if (page.type === "entity" && page.seo) {
    // A list's later page is its own page (docs/13 §3, §7): a listing's number and canonical
    // come from resolve, a blog archive's or author's from the address
    const isArchive =
      page.entity_type === "post_category" ||
      page.entity_type === "post_tag" ||
      page.entity_type === "post_author"
    if (isArchive) {
      const number = blogPageOf(url.searchParams.get("sayfa") ?? undefined) ?? 1
      // Under a prefixed language the page's own address carries the prefix (docs/24 C8)
      const locale = await requestPrefixedLocale()
      const self = locale ? prefixedLocation(locale, url.pathname) : url.pathname
      return metadataOf(pagedSeo(page.seo, number, t, self))
    }
    return metadataOf(pagedSeo(page.seo, page.listing?.page ?? 1, t))
  }
  return notFoundMetadata()
}

/**
 * Every address that is not one of the storefront's own pages (adr/0046
 * §3): the backend says what lives there, the theme shows it. Redirects
 * and 410s normally leave from `proxy.ts` with their own codes; these
 * branches only cover a rule saved between the two calls.
 */
export default async function CatchAllPage({ params }: CatchAllProps) {
  if (await isNextOwnPath(params)) {
    return notFound()
  }
  const { url, page } = await resolution()
  switch (page.type) {
    case "redirect":
      return page.status === 301 ? permanentRedirect(page.location) : redirect(page.location)
    case "gone":
    case "not_found":
      return notFound()
    case "entity":
      return (
        <>
          {/* What the page is, for the shop's pop-ups (adr/0080 §3); draws nothing */}
          <PopupPage kind={popupPageOfEntity(page.entity_type)} />
          <EntityScreen page={page} url={url} />
        </>
      )
  }
}
