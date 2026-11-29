import { useQuery } from "@tanstack/react-query"
import { sectionQuery } from "@/features/settings/api/sections"
import type { SeoSettings } from "@/features/settings/api/sections"
import { STOREFRONT_EXTRA_LOCALES } from "@/features/settings/storefront-languages"

/** The default language: the design and the menus themselves. */
export const SOURCE_LOCALE = "tr"

/**
 * The storefront languages turned on besides Turkish ("Vitrin dilleri",
 * `storefront_locales`), in the panel's order; none while they load or
 * cannot be read: the editors stay Turkish only.
 */
export function useExtraLocales(): string[] {
  const { data } = useQuery(sectionQuery<SeoSettings>("seo"))
  const on = data?.values.storefront_locales ?? []
  return STOREFRONT_EXTRA_LOCALES.filter((locale) => on.includes(locale))
}
