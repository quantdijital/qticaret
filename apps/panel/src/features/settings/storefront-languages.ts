import { STOREFRONT_EXTRA_LOCALES, type StorefrontExtraLocale } from "@qticaret/types/locale"
import type { SeoSettings } from "@/features/settings/api/sections"

/**
 * The storefront languages a shop may turn on besides Turkish (docs/24
 * B-6): the platform's one list (`@qticaret/types/locale`); a new language
 * also needs its words under `settings.seo.languages`.
 */
export { STOREFRONT_EXTRA_LOCALES }
export type ExtraLocale = StorefrontExtraLocale

/** The x-default select's "automatic" choice: no target saved (null), the backend picks. */
export const AUTO_X_DEFAULT = "auto"

/** The "Vitrin dilleri" card's form. */
export interface LanguageValues {
  locales: Record<ExtraLocale, boolean>
  xDefault: string
  banner: boolean
}

export const languageValuesOf = (saved: SeoSettings): LanguageValues => ({
  locales: Object.fromEntries(
    STOREFRONT_EXTRA_LOCALES.map((locale) => [locale, saved.storefront_locales.includes(locale)])
  ) as Record<ExtraLocale, boolean>,
  xDefault: saved.hreflang_x_default ?? AUTO_X_DEFAULT,
  banner: saved.language_banner,
})

/**
 * What the card saves: the languages on, the x-default target (Turkish
 * always; a language turned off goes back to automatic) and the band.
 */
export function languagePayloadOf(values: LanguageValues): Partial<SeoSettings> {
  const locales = STOREFRONT_EXTRA_LOCALES.filter((locale) => values.locales[locale])
  const target = values.xDefault
  const kept = target === "tr" || (locales as readonly string[]).includes(target)
  return {
    storefront_locales: locales,
    hreflang_x_default: kept ? target : null,
    language_banner: values.banner,
  }
}
