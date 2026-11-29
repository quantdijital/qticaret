/** Locales the platform serves. Turkish is the default; more arrive with F19. */
export const SUPPORTED_LOCALES = ["tr"] as const
export type Locale = (typeof SUPPORTED_LOCALES)[number]
// The backend's CATALOG_LOCALE is this value, held equal by its catalog-locale test
export const DEFAULT_LOCALE: Locale = "tr"

/**
 * The storefront's other languages, each under its prefix (`/en`, docs/24
 * §1, §3 B): the one list. The storefront's route map and proxy, and the
 * panel's language settings take it from here; the backend, which loads no
 * workspace source at run time, keeps `LOCALE_ROOTS` equal to it by a test.
 * Adding a language (`de`) is a line here and in the backend list, a column
 * in the route map and a messages file.
 */
export const STOREFRONT_EXTRA_LOCALES = ["en"] as const
export type StorefrontExtraLocale = (typeof STOREFRONT_EXTRA_LOCALES)[number]

/** ISO 4217 currencies the platform prices in. */
export const SUPPORTED_CURRENCIES = ["try"] as const
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number]
export const DEFAULT_CURRENCY: CurrencyCode = "try"

export function isSupportedLocale(value: string): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value)
}
