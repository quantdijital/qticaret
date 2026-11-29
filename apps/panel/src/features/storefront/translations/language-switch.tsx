import { Languages } from "lucide-react"
import { useTranslation } from "react-i18next"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"

const T = "storefront.translations"

import { SOURCE_LOCALE } from "./extra-locales"
/**
 * Which language the theme editor or the menu screen edits (adr/0089 Ek
 * C5): Turkish (the design itself) or another storefront language (its
 * words only). Shown only once another language is turned on.
 */
export function LanguageSwitch({
  locales,
  value,
  onChange,
  className,
}: {
  locales: readonly string[]
  value: string
  onChange: (locale: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  if (locales.length === 0) {
    return null
  }
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      aria-label={t(`${T}.switch`)}
      className={className}
      value={value}
      onValueChange={(next) => {
        if (next) {
          onChange(next)
        }
      }}
    >
      <ToggleGroupItem value={SOURCE_LOCALE} aria-label={t(`${T}.name.tr`)}>
        <Languages aria-hidden="true" />
        TR
      </ToggleGroupItem>
      {locales.map((locale) => (
        <ToggleGroupItem key={locale} value={locale} aria-label={t(`${T}.name.${locale}`)}>
          {locale.toUpperCase()}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
