import { ValidationError } from "../errors"
import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "../seo/locales"

/**
 * The languages a record of ours may be translated into (adr/0089): every
 * storefront language but the default, whose row is the source. A language
 * is one more line in `LOCALE_ROOTS`, nothing here.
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
