import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"
import type { StorefrontExtraLocale } from "@qticaret/types/locale"
import type { TranslationType } from "@/features/translations/api"
import { RecordTranslationBadges } from "@/features/translations/components/translation-badge"

const TURKISH = "tr"

/**
 * "Türkçe | English" over an edit screen's form (docs/24 §3 C6): only
 * when the shop turned a storefront language on ("Vitrin dilleri"), with
 * each language's completeness beside it. Each language is named in its
 * own words, as a language switch does.
 */
export function LanguageBar({
  type,
  id,
  locales,
  locale,
  onChange,
}: {
  type: TranslationType
  id: string
  locales: readonly StorefrontExtraLocale[]
  locale: StorefrontExtraLocale | null
  onChange: (locale: StorefrontExtraLocale | null) => void
}) {
  const { t } = useTranslation()
  if (locales.length === 0) {
    return null
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        aria-label={t("translations.tabs.label")}
        value={locale ?? TURKISH}
        onValueChange={(next) => {
          if (next) {
            onChange(next === TURKISH ? null : (next as StorefrontExtraLocale))
          }
        }}
      >
        {[TURKISH, ...locales].map((code) => (
          <ToggleGroupItem
            key={code}
            value={code}
            className="px-3 text-xs data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
          >
            {t(`translations.tabs.${code}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <RecordTranslationBadges type={type} id={id} locales={locales} />
    </div>
  )
}

/**
 * The Turkish form under a language's: shown for reference, nothing in it
 * can be changed (prices, stock, pictures, relations are the same in every
 * language). `inert` keeps focus, clicks and rich editors out.
 */
export function LanguageScope({ locked, children }: { locked: boolean; children: ReactNode }) {
  const { t } = useTranslation()
  if (!locked) {
    return <>{children}</>
  }
  return (
    <section aria-label={t("translations.scope.label")} className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t("translations.scope.hint")}</p>
      <fieldset disabled inert className="min-w-0 opacity-60">
        {children}
      </fieldset>
    </section>
  )
}
