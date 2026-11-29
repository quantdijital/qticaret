import type { usePageLanguage } from "@/features/translations/locales"
import { LanguageBar } from "@/features/translations/components/language-bar"
import { TranslationForm } from "@/features/translations/components/translation-form"
import { TRANSLATION_SCREENS } from "@/features/translations/screens"
import type { TranslationType } from "@/features/translations/api"

/**
 * An edit screen's language switch and, in a language, its form (docs/24
 * §3 C6): nothing while the shop serves Turkish only. The page wraps its
 * Turkish form in `LanguageScope` so it is read only in a language.
 */
export function TranslationSection({
  type,
  id,
  reference,
  language,
}: {
  type: TranslationType
  id: string
  /** The Turkish values by field name. */
  reference: Readonly<Record<string, unknown>>
  language: ReturnType<typeof usePageLanguage>
}) {
  if (language.locales.length === 0) {
    return null
  }
  return (
    <>
      <LanguageBar
        type={type}
        id={id}
        locales={language.locales}
        locale={language.locale}
        onChange={language.setLocale}
      />
      {language.locale ? (
        <TranslationForm
          key={language.locale}
          screen={TRANSLATION_SCREENS[type]}
          id={id}
          locale={language.locale}
          reference={reference}
        />
      ) : null}
    </>
  )
}
