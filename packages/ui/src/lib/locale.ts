import { ROUTE_DEFAULT_LOCALE } from "../routes"
import type { RouteLocale } from "../routes"

/**
 * How each storefront language is written outside its words (docs/24 B-3,
 * K9): the BCP 47 tag `Intl` formats with and `<html lang>` carries, and
 * Open Graph's `og:locale`. A new language in `PREFIXED_LOCALES` needs its
 * row here (the type asks for it).
 */
export const LOCALE_FORMATS = {
  tr: { lang: "tr", tag: "tr-TR", og: "tr_TR" },
  en: { lang: "en", tag: "en-US", og: "en_US" },
} as const satisfies Record<RouteLocale, { lang: string; tag: string; og: string }>

/** `Intl`'s tag for a language: "tr-TR", "en-US". */
export const intlTag = (locale: RouteLocale): string => LOCALE_FORMATS[locale].tag

/**
 * The language a set of words speaks (`Translate.locale`, the request's,
 * B-3); the default when it does not say (a test's words, a fixed list).
 */
export const localeOf = (words?: { readonly locale?: RouteLocale } | null): RouteLocale =>
  words?.locale ?? ROUTE_DEFAULT_LOCALE

const formats = new Map<string, Intl.DateTimeFormat>()

/**
 * A date format in a language, made once per language and options (the
 * `DATE` constants of the views, now per request's language).
 */
export function dateFormat(
  locale: RouteLocale,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  let format = formats.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(intlTag(locale), options)
    formats.set(key, format)
  }
  return format
}

const numbers = new Map<string, Intl.NumberFormat>()

/** A number format in a language, made once per language and options. */
export function numberFormat(
  locale: RouteLocale,
  options: Intl.NumberFormatOptions = {}
): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  let format = numbers.get(key)
  if (!format) {
    format = new Intl.NumberFormat(intlTag(locale), options)
    numbers.set(key, format)
  }
  return format
}

/** A count in a language's digit groups ("1.250" in Turkish, "1,250" in English). */
export const formatCount = (count: number, locale: RouteLocale = ROUTE_DEFAULT_LOCALE): string =>
  numberFormat(locale).format(count)
