import { ValidationError } from "../errors"
import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "../seo/locales"

/**
 * The languages a translation may be stored in: every storefront language
 * but the default, whose row is the source (adr/0089 for our records;
 * docs/24 §2.1, §3 C1 for Medusa's core translations). A language is one
 * more line in `LOCALE_ROOTS`, nothing here. Medusa itself checks no code
 * (its `validateTranslationsStep` is in no workflow, 2.22.7), and its Store
 * API matches `?locale=` to `locale_code` exactly, with no fallback from
 * `en-US` to `en`; a row under any other code would never be served.
 */
export const TRANSLATION_LOCALES: readonly string[] = STOREFRONT_LOCALES.filter(
  (locale) => locale !== CATALOG_LOCALE
)

/** Whether `value` is a translation target, exactly (`en`, not `EN`, `en-US` or `tr`). */
export const isTranslationLocale = (value: unknown): value is string =>
  typeof value === "string" && TRANSLATION_LOCALES.includes(value)

/**
 * A translation target, checked: the default language is the source and
 * never a target; anything else unknown is refused.
 */
export function translationLocaleOf(value: unknown, field = "locale"): string {
  if (isTranslationLocale(value)) {
    return value
  }
  throw new ValidationError(
    value === CATALOG_LOCALE ? "translation.locale_is_source" : "translation.locale_invalid",
    { field }
  )
}

/**
 * The language an admin read or write of our records names (`?locale=`):
 * none is the default language (today's behaviour), a translation target
 * is itself, anything else is refused.
 */
export function contentLocaleOf(value: unknown, field = "locale"): string {
  if (value === undefined || value === null || value === "" || value === CATALOG_LOCALE) {
    return CATALOG_LOCALE
  }
  return translationLocaleOf(value, field)
}

/**
 * The locale codes in `entries` a Medusa translation may not be stored in,
 * each once. An entry without `locale_code` is skipped (an update that
 * keeps its language); one with a code that is no string is refused.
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
