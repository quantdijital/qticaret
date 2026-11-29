import type { LanguageBandWords, LanguageSetup } from "@qticaret/ui/lib/languages"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import type { RouteLocale } from "@qticaret/ui/routes"
import { wordsIn } from "@/lib/i18n"
import { localesOf } from "@/lib/store-api/edge-locales"
import type { SiteAnswer } from "@/lib/store-api/requests"

/** A single-language shop's: no switcher, no band (every shop until it turns a language on). */
export const NO_LANGUAGES: LanguageSetup = { locales: [], band: null }

/** The band's words in a language: the band speaks the language it offers. */
function bandWordsIn(locale: RouteLocale): LanguageBandWords {
  const t = wordsIn(locale)
  return {
    text: t("language.band_text"),
    link: t("language.band_link"),
    close: t("language.band_close"),
  }
}

/**
 * The frame's language setup (docs/24 B-6) from the site answer: the
 * languages the shop turned on (each checked against the route map, as the
 * proxy reads them) and the band's words in each served language unless
 * the shop turned the band off (`language_banner`, on when absent) or the
 * page is a design preview. No answer, or no language on: none.
 */
export function languageSetupOf(
  site: Pick<SiteAnswer, "storefront_locales" | "language_banner"> | null,
  preview = false
): LanguageSetup {
  const locales = localesOf(site?.storefront_locales)
  if (locales.length === 0) {
    return NO_LANGUAGES
  }
  const served: RouteLocale[] = [ROUTE_DEFAULT_LOCALE, ...locales]
  const band =
    preview || site?.language_banner === false
      ? null
      : Object.fromEntries(served.map((locale) => [locale, bandWordsIn(locale)]))
  return { locales, band }
}
