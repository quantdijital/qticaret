import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "../seo/locales"

/**
 * The languages a Medusa translation may be stored in (docs/24 §2.1, §3 C1).
 * The catalogue is written in the default language (Turkish), so a
 * translation is only ever into one of the storefront's other languages
 * (`/en/...`), and nothing else. Medusa itself checks no code (its
 * `validateTranslationsStep` is in no workflow, 2.22.7), and its Store API
 * matches `?locale=` to `locale_code` exactly, with no fallback from
 * `en-US` to `en`; a row under any other code would never be served.
 */
export const TRANSLATION_LOCALES: readonly string[] = STOREFRONT_LOCALES.filter(
  (locale) => locale !== CATALOG_LOCALE
)

/** Whether `value` is a language a translation may be stored in, exactly (`en`, not `EN` or `en-US`). */
export const isTranslationLocale = (value: unknown): value is string =>
  typeof value === "string" && TRANSLATION_LOCALES.includes(value)

/**
 * The locale codes in `entries` a translation may not be stored in, each
 * once. An entry without `locale_code` is skipped (an update that keeps
 * its language); one with a code that is no string is refused.
 */
export function unsupportedTranslationLocales(entries: unknown): string[] {
  if (!Array.isArray(entries)) {
    return []
  }
  const refused = new Set<string>()
  for (const entry of entries) {
    if (entry === null || typeof entry !== "object" || !("locale_code" in entry)) {
      continue
    }
    const code = (entry as { locale_code?: unknown }).locale_code
    if (code === undefined) {
      continue
    }
    if (!isTranslationLocale(code)) {
      refused.add(typeof code === "string" ? code : typeof code)
    }
  }
  return [...refused]
}
