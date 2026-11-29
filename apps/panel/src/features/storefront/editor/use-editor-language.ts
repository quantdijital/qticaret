import { useCallback, useState } from "react"
import { SOURCE_LOCALE, useExtraLocales } from "@/features/storefront/translations/extra-locales"

/**
 * The language the theme editor edits (adr/0089 Ek C5): Turkish is the
 * design itself; another storefront language, its words only. A language
 * turned off since falls back to Turkish. `onSwitch` runs before the
 * language changes (the structure is Turkish only: whatever was open closes).
 * The preview shows the language edited (`shown`, the storefront under its
 * prefix); each save of its words (`textsSaved`) counts in `saves`, which
 * the preview adds to its rounds so the frame redraws with them.
 */
export function useEditorLanguage(onSwitch: () => void) {
  const locales = useExtraLocales()
  const [locale, setLocale] = useState(SOURCE_LOCALE)
  const [saves, setSaves] = useState(0)
  const translating = locale !== SOURCE_LOCALE && locales.includes(locale)
  const textsSaved = useCallback(() => {
    setSaves((was) => was + 1)
  }, [])
  return {
    locale,
    translating,
    shown: translating ? locale : SOURCE_LOCALE,
    saves,
    textsSaved,
    switch: {
      locales,
      value: translating ? locale : SOURCE_LOCALE,
      onChange: (next: string) => {
        onSwitch()
        setLocale(next)
      },
    },
  }
}
