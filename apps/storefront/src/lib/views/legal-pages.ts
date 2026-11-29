import { LOCALE_FORMATS } from "@qticaret/ui/lib/locale"
import type { RouteLocale } from "@qticaret/ui/routes"
import { ROUTE_DEFAULT_LOCALE, routeTo } from "@qticaret/ui/routes"

/**
 * The shop's legal texts as pages of their own (F13.1, D10): one address
 * per kind and language. Turkish under `/yasal` with today's slugs
 * (unchanged); English under `/en/policies` with English slugs (docs/24
 * E1; Shopify's where there is one). Pure: the pages read the texts.
 */
export const LEGAL_PAGES = {
  "mesafeli-satis-sozlesmesi": "distance_sales",
  "on-bilgilendirme-formu": "pre_information",
  "kvkk-aydinlatma-metni": "privacy_notice",
  "cerez-politikasi": "cookie_policy",
  "iade-politikasi": "return_policy",
  "kargo-politikasi": "shipping_policy",
  "uyelik-sozlesmesi": "membership",
} as const

export type LegalSlug = keyof typeof LEGAL_PAGES
export type LegalKind = (typeof LEGAL_PAGES)[LegalSlug]

/** Each language's slugs, every kind once (the type asks for every language). */
export const LEGAL_SLUGS: Readonly<Record<RouteLocale, Readonly<Record<string, LegalKind>>>> = {
  tr: LEGAL_PAGES,
  en: {
    "distance-sales-agreement": "distance_sales",
    "preliminary-information-form": "pre_information",
    "privacy-policy": "privacy_notice",
    "cookie-policy": "cookie_policy",
    "refund-policy": "return_policy",
    "shipping-policy": "shipping_policy",
    "membership-agreement": "membership",
  },
}

export const isLegalSlug = (value: string): value is LegalSlug => Object.hasOwn(LEGAL_PAGES, value)

export const isLegalKind = (value: string): value is LegalKind =>
  (Object.values(LEGAL_PAGES) as string[]).includes(value)

/** A kind's slug in a language. */
export function legalSlugOf(kind: LegalKind, locale: RouteLocale): string {
  return Object.entries(LEGAL_SLUGS[locale]).find(([, each]) => each === kind)?.[0] ?? ""
}

/** A kind's page in a language. */
export const legalPath = (kind: LegalKind, locale: RouteLocale = ROUTE_DEFAULT_LOCALE): string =>
  routeTo("legalPage", locale, { slug: legalSlugOf(kind, locale) })

/**
 * What an address under the legal pages is: the kind to draw in its
 * language; a Turkish slug under another language's prefix (the address
 * before docs/24 E1) goes to the kind's page in that language; anything
 * else is no page.
 */
export function legalPageOf(
  slug: string,
  locale: RouteLocale
): { kind: LegalKind } | { redirect: string } | null {
  const slugs = LEGAL_SLUGS[locale]
  const own = Object.hasOwn(slugs, slug) ? slugs[slug] : undefined
  if (own) {
    return { kind: own }
  }
  if (locale !== ROUTE_DEFAULT_LOCALE && isLegalSlug(slug)) {
    return { redirect: legalPath(LEGAL_PAGES[slug], locale) }
  }
  return null
}

/**
 * A legal page's canonical and its hreflang set (docs/24 §7, E1): each
 * language's page links the other while both are served (the English
 * text approved and the language turned on), x-default the Turkish one;
 * alone, only its canonical. `origin` is the canonical host's.
 */
export function legalAlternates(
  origin: string,
  kind: LegalKind,
  locale: RouteLocale,
  others: readonly RouteLocale[]
): { canonical: string; languages?: Record<string, string> } {
  const url = (each: RouteLocale) => `${origin}${legalPath(kind, each)}`
  const members = [...new Set<RouteLocale>([ROUTE_DEFAULT_LOCALE, locale, ...others])]
  if (members.length < 2) {
    return { canonical: url(locale) }
  }
  return {
    canonical: url(locale),
    languages: {
      ...Object.fromEntries(members.map((each) => [LOCALE_FORMATS[each].lang, url(each)])),
      "x-default": url(ROUTE_DEFAULT_LOCALE),
    },
  }
}
