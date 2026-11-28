import { LOCALE_ROOTS } from "./paths"

/**
 * The storefront's languages (docs/24 §3 B-4, §5 row 6). Turkish is the
 * default and has no URL prefix; every other language is one of
 * `LOCALE_ROOTS` and lives under its code (`/en/...`). A language is one
 * more line in `LOCALE_ROOTS`, nothing here.
 *
 * The URL registry keeps a record's path without the prefix: its language
 * is the entry's `locale` (`modules/url-registry/validation.ts`).
 */

/**
 * The catalogue's and the storefront's default language: the platform's
 * `DEFAULT_LOCALE` in `@qticaret/types` (`src/locale.ts`), which owns the
 * value; a test holds the two equal (`catalog-locale.unit.spec.ts`). Not
 * imported: a deployed shop loads only the shared packages' compiled
 * CommonJS copies (adr/0061 Ek C10), and that ES module file is none of them.
 */
export const CATALOG_LOCALE = "tr"

/** Every language the storefront may be asked in, the default first. */
export const STOREFRONT_LOCALES: readonly string[] = [CATALOG_LOCALE, ...LOCALE_ROOTS]

/** Whether `value` is one of the storefront's languages, exactly (`en`, not `EN` or `en-US`). */
export const isStorefrontLocale = (value: unknown): value is string =>
  typeof value === "string" && STOREFRONT_LOCALES.includes(value)

/**
 * The language a Store API call asked for (`?locale=`, `req.locale`): none
 * is the default; one of the storefront's languages is itself; anything
 * else is null, so the caller refuses it rather than answer, or cache an
 * answer, under a key nobody serves (docs/24 §7 K24).
 */
export function storefrontLocaleOf(value: unknown): string | null {
  if (value === undefined || value === null || value === "") {
    return CATALOG_LOCALE
  }
  return isStorefrontLocale(value) ? value : null
}

/**
 * The URL a visitor sees for a registry path in `locale`: the default
 * language's as stored (`/bicak`), another's under its root (`/en/knife`,
 * `/en` for the home page).
 */
export function storefrontPathIn(locale: string, path: string): string {
  if (locale === CATALOG_LOCALE) {
    return path
  }
  return path === "/" ? `/${locale}` : `/${locale}${path}`
}
