import { ROUTE_DEFAULT_LOCALE, ROUTE_LOCALES, routeOf, routeTo } from "../routes"
import type { RouteKey, RouteLocale, RouteParamsArg } from "../routes"
import { LOCALE_FORMATS } from "./locale"

/*
 * The storefront's language switcher and suggestion band (docs/24 B-6,
 * §5 row 1, K2): plain links to the same page in another language, never
 * a redirect, and nothing at all while the shop serves one language.
 */

/** Each language's own name, as a visitor who reads it looks for it (not translated). */
export const LANGUAGE_NAMES: Readonly<Record<RouteLocale, string>> = {
  tr: "Türkçe",
  en: "English",
}

/** One language's link: the page's counterpart there. */
export interface LanguageLink {
  locale: RouteLocale
  /** Its `lang` and `hreflang`: the language code (`en`). */
  lang: string
  /** The language's own name. */
  name: string
  href: string
  /** The page's own language. */
  current: boolean
}

/** The suggestion band's words, in the language it suggests. */
export interface LanguageBandWords {
  text: string
  link: string
  close: string
}

/**
 * What the storefront's frame tells the theme: the languages the shop
 * serves (the default first; one alone: no switcher, no band) and the band's
 * words per language (none: the shop turned the band off).
 */
export interface LanguageSetup {
  locales: readonly RouteLocale[]
  band: Partial<Record<RouteLocale, LanguageBandWords>> | null
}

/** The page's addresses in other languages its `<head>` names (hreflang), by language code. */
export type LanguageAlternates = Readonly<Partial<Record<string, string>>>

/** The same system page in `target`; null when `pathname` is no system page. */
function systemCounterpart(pathname: string, target: RouteLocale): string | null {
  const match = routeOf(pathname)
  if (!match) {
    return null
  }
  const params = [match.params] as unknown as RouteParamsArg<RouteKey>
  try {
    return routeTo(match.key, target, ...params)
  } catch {
    return null
  }
}

/**
 * The page's counterpart in `target`: a system page's from the route map;
 * a record's (a product, a category…) from its hreflang set when the page
 * has one; otherwise the language's home, never a guessed address.
 */
export function counterpartOf(
  pathname: string,
  target: RouteLocale,
  alternates: LanguageAlternates = {}
): string {
  const system = systemCounterpart(pathname, target)
  if (system !== null) {
    return system
  }
  return alternates[LOCALE_FORMATS[target].lang] ?? routeTo("home", target)
}

/**
 * The switcher's links, one per language the shop serves, in the list's
 * order; none while it serves one language only.
 */
export function languageLinksOf(
  pathname: string,
  current: RouteLocale,
  locales: readonly RouteLocale[],
  alternates: LanguageAlternates = {}
): LanguageLink[] {
  const served = ROUTE_LOCALES.filter(
    (locale) => locale === ROUTE_DEFAULT_LOCALE || locales.includes(locale)
  )
  if (served.length < 2) {
    return []
  }
  return served.map((locale) => ({
    locale,
    lang: LOCALE_FORMATS[locale].lang,
    name: LANGUAGE_NAMES[locale],
    href:
      locale === current
        ? (systemCounterpart(pathname, locale) ?? pathname)
        : counterpartOf(pathname, locale, alternates),
    current: locale === current,
  }))
}

/**
 * The language the band offers: the first of the browser's languages
 * (`navigator.languages`, `en-GB` read as `en`) that the shop serves; none
 * when that is the page's own, or none is served.
 */
export function suggestedLocale(
  browser: readonly string[],
  current: RouteLocale,
  links: readonly LanguageLink[]
): RouteLocale | null {
  for (const tag of browser) {
    const code = tag.toLowerCase().split("-")[0] ?? ""
    const link = links.find((each) => each.lang === code)
    if (link) {
      return link.locale === current ? null : link.locale
    }
  }
  return null
}

// Crawlers and previews: the band is a visitor's convenience, never drawn for them (§5 row 1)
const BOT_AGENT =
  /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|lighthouse|headless/i

/** Whether a user agent is a crawler (or a headless checker) rather than a visitor. */
export const isBotAgent = (agent: string): boolean => agent === "" || BOT_AGENT.test(agent)

/**
 * The page's hreflang set as its `<head>` prints it (`<link rel="alternate"
 * hreflang>`): each code's address, its path only when it is on this host.
 */
export function alternatesIn(doc: Pick<Document, "querySelectorAll">, origin: string) {
  const found: Record<string, string> = {}
  for (const link of doc.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')) {
    const code = link.getAttribute("hreflang") ?? ""
    const href = link.getAttribute("href") ?? ""
    if (code === "" || code === "x-default" || href === "") {
      continue
    }
    try {
      const url = new URL(href, origin)
      found[code] = url.origin === origin ? `${url.pathname}${url.search}` : url.href
    } catch {
      // A malformed address names nothing
    }
  }
  return found as LanguageAlternates
}
