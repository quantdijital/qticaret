import type { Translate } from "@qticaret/ui"
import { ROUTE_DEFAULT_LOCALE, isPrefixedLocale } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"
import type { MessageKey } from "."

type ErrorKey = "error.title" | "error.body" | "error.retry" | "error.home"

/**
 * The words of the error pages (`app/error.tsx`, `app/global-error.tsx`).
 * Those are client components that every page loads, so whatever they
 * import ships in every page's script: the whole dictionary (`tr.json`)
 * is 64 KB, 19 KB gzipped (docs/21, 2026-11-06). The theme's error page
 * needs these four, in each language. A test keeps each equal to its
 * language's file and checks the themes' error pages ask for no other key.
 */
export const ERROR_MESSAGES_BY_LOCALE = {
  tr: {
    "error.title": "Sayfa şu an açılamadı",
    "error.body": "Kısa bir aksaklık oldu. Birkaç saniye sonra yeniden deneyin.",
    "error.retry": "Tekrar dene",
    "error.home": "Ana sayfa",
  },
  en: {
    "error.title": "This page can't be opened right now",
    "error.body": "Something went wrong for a moment. Please try again in a few seconds.",
    "error.retry": "Try again",
    "error.home": "Home",
  },
} as const satisfies Record<RouteLocale, Record<ErrorKey & MessageKey, string>>

/** The Turkish ones (the default language's). */
export const ERROR_MESSAGES = ERROR_MESSAGES_BY_LOCALE[ROUTE_DEFAULT_LOCALE]

/** The error pages' `t` in a language: a key it does not hold shows the key, as the full one does. */
export function errorWordsIn(locale: RouteLocale): Translate {
  const messages: Readonly<Record<string, string>> = ERROR_MESSAGES_BY_LOCALE[locale]
  return Object.assign((key: string) => messages[key] ?? key, { locale })
}

/** The Turkish error words. */
export const errorT: Translate = errorWordsIn(ROUTE_DEFAULT_LOCALE)

/**
 * The language of the address the browser shows (`/en/...`): the global
 * error page stands outside the frame that hands the language down.
 */
export function pathLocale(pathname: string | null | undefined): RouteLocale {
  const first = (pathname ?? "").split("/")[1] ?? ""
  return isPrefixedLocale(first) ? first : ROUTE_DEFAULT_LOCALE
}
