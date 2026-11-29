import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { requestT, requestLocale } from "@/lib/i18n/request"
import { localeMetadata } from "@/lib/seo/locale-metadata"
import { localesOf } from "@/lib/store-api/edge-locales"
import { siteSeo } from "@/lib/store-api/requests"
import {
  legalAlternates,
  legalDocument,
  legalPageOf,
  legalPath,
  publishedLegalLinks,
} from "@/lib/views/legal"
import type { LegalKind } from "@/lib/views/legal"
import { withOutline } from "@/lib/views/legal-outline"
import { pageAnchors } from "@/lib/views/page-anchors"
import { theme } from "@/theme"
import { ROUTE_DEFAULT_LOCALE, routeTo } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"
import { dateFormat, localeOf } from "@qticaret/ui/lib/locale"

type Params = Promise<{ slug: string }>

const DATE: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Istanbul",
}

/** The kind the address names in the request's language; null: no such page. */
async function pageOf(slug: string) {
  const locale = await requestLocale()
  const page = legalPageOf(slug, locale)
  return { locale, kind: page && "kind" in page ? page.kind : null, page }
}

/**
 * The languages besides `locale` the kind is served in: the Turkish text
 * for another language's page; for the Turkish page, each language the
 * shop turned on whose text is approved (docs/24 E1).
 */
async function otherLanguages(kind: LegalKind, locale: RouteLocale): Promise<RouteLocale[]> {
  if (locale !== ROUTE_DEFAULT_LOCALE) {
    return [ROUTE_DEFAULT_LOCALE]
  }
  const on = localesOf((await siteSeo()).storefront_locales)
  const texts = await Promise.all(on.map((each) => legalDocument(kind, each)))
  return on.filter((_, index) => texts[index] !== null)
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params
  const { locale, kind } = await pageOf(slug)
  const [site, document] = await Promise.all([siteSeo(), kind ? legalDocument(kind, locale) : null])
  if (!kind || !document) {
    return { robots: "noindex,nofollow" }
  }
  const title = { absolute: `${document.title} | ${site.shop.name}` }
  // A legal text is for reading, not for search results
  const robots = "noindex,follow"
  if (!site.canonical_host) {
    return localeMetadata({ title, alternates: null, robots })
  }
  const alternates = legalAlternates(
    `https://${site.canonical_host}`,
    kind,
    locale,
    await otherLanguages(kind, locale)
  )
  if (locale === ROUTE_DEFAULT_LOCALE) {
    // The Turkish page as before, the other languages' pages named beside it when there are
    return localeMetadata({ title, alternates, robots })
  }
  return { title, alternates, robots }
}

/**
 * `/yasal/:slug` (D10): one of the shop's published legal texts, its
 * headings as a table of contents, the shop's other published texts beside.
 * `/en/policies/:slug` (docs/24 E1): the approved English text, its Turkish
 * text linked first among the others; without one, the Turkish page.
 */
export default async function LegalPage({ params }: { params: Params }) {
  const t = await requestT()
  const { slug } = await params
  const { locale, kind, page } = await pageOf(slug)
  if (page && "redirect" in page) {
    redirect(page.redirect)
  }
  if (!kind) {
    notFound()
  }
  const [document, links] = await Promise.all([legalDocument(kind, locale), publishedLegalLinks()])
  if (!document) {
    if (locale !== ROUTE_DEFAULT_LOCALE && (await legalDocument(kind))) {
      // Not yet in this language: the binding Turkish text
      redirect(legalPath(kind, ROUTE_DEFAULT_LOCALE))
    }
    notFound()
  }
  const { html, outline } = withOutline(document.html, pageAnchors())
  const published = document.published_at ? new Date(document.published_at) : null
  const own = routeTo("legalPage", localeOf(t), { slug })
  const turkish = document.source
    ? [
        {
          label: t("legal.turkish_text", { title: document.source.title }),
          path: legalPath(kind, ROUTE_DEFAULT_LOCALE),
        },
      ]
    : []
  return (
    <theme.LegalPage
      t={t}
      view={{
        title: document.title,
        html,
        outline,
        updated:
          published && !Number.isNaN(published.getTime())
            ? {
                label: dateFormat(localeOf(t), DATE).format(published),
                dateTime: published.toISOString(),
              }
            : null,
        others: [
          ...turkish,
          ...links.filter(
            (link) => link.path !== own && !turkish.some((each) => each.path === link.path)
          ),
        ],
        breadcrumbs: [
          { label: t("home.label"), path: routeTo("home", localeOf(t)) },
          { label: document.title, path: null },
        ],
      }}
    />
  )
}
