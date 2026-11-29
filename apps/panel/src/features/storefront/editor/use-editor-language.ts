import { useState } from "react"
import { SOURCE_LOCALE, useExtraLocales } from "@/features/storefront/translations/extra-locales"

/**
 * The language the theme editor edits (adr/0089 Ek C5): Turkish is the
 * design itself; another storefront language, its words only. A language
 * turned off since falls back to Turkish. `onSwitch` runs before the
 * language changes (the structure is Turkish only: whatever was open closes).
 */
export function useEditorLanguage(onSwitch: () => void) {
  const locales = useExtraLocales()
  const [locale, setLocale] = useState(SOURCE_LOCALE)
  const translating = locale !== SOURCE_LOCALE && locales.includes(locale)
  return {
    locale,
    translating,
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
