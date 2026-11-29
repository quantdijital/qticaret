import { useQuery } from "@tanstack/react-query"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { z } from "zod"
import { STOREFRONT_EXTRA_LOCALES } from "@qticaret/types/locale"
import type { StorefrontExtraLocale } from "@qticaret/types/locale"
import { sectionQuery } from "@/features/settings/api/sections"
import type { SeoSettings } from "@/features/settings/api/sections"

/**
 * The language an edit screen shows (docs/24 §3 C6): Turkish, the source,
 * without `?lang`; a storefront language with it (`/brands/x?lang=en`), so
 * the "Eksik çeviriler" list links straight into the English form.
 */
export const languageSearchSchema = z.object({
  lang: z.enum(STOREFRONT_EXTRA_LOCALES).optional().catch(undefined),
})
export type LanguageSearch = z.infer<typeof languageSearchSchema>

/**
 * The storefront languages the shop turned on besides Turkish ("Vitrin
 * dilleri"), in the platform's order: none hides every language tab.
 */
export function useExtraLocales(): readonly StorefrontExtraLocale[] {
  const seo = useQuery(sectionQuery<SeoSettings>("seo"))
  const on = seo.data?.values.storefront_locales ?? []
  return STOREFRONT_EXTRA_LOCALES.filter((locale) => on.includes(locale))
}

/**
 * The edit screen's language and how to change it: null is Turkish. A
 * language in the URL the shop has not turned on is Turkish too.
 */
export function usePageLanguage(): {
  locales: readonly StorefrontExtraLocale[]
  locale: StorefrontExtraLocale | null
  setLocale: (locale: StorefrontExtraLocale | null) => void
} {
  const locales = useExtraLocales()
  const search: LanguageSearch = useSearch({ strict: false })
  const navigate = useNavigate()
  const asked = search.lang
  const locale = asked && locales.includes(asked) ? asked : null
  return {
    locales,
    locale,
    setLocale: (next) => {
      void navigate({
        to: ".",
        search: (previous: Record<string, unknown>) => ({
          ...previous,
          lang: next ?? undefined,
        }),
        replace: true,
        resetScroll: false,
      } as never)
    },
  }
}
