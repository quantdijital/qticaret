/**
 * The system pages robots.txt keeps out (docs/13 §6, docs/24 §3 B-5), by
 * their address in each storefront language: the cart, checkout, account
 * and search, as the storefront's route map names them
 * (`packages/ui/src/routes.ts`, not imported: a deployed shop loads only
 * the shared packages' compiled copies, adr/0061 Ek C10; a test holds the
 * two equal, `robots-locales.unit.spec.ts`). Turkish's lines are the
 * default template's; another language's are added only while the shop
 * has turned it on.
 */
export const ROBOTS_SYSTEM_PATHS: Readonly<Record<string, readonly string[]>> = {
  tr: ["/sepet", "/odeme", "/hesap", "/arama"],
  en: ["/en/cart", "/en/checkout", "/en/account", "/en/search"],
}

/**
 * A system page exactly, below it and with a query: a bare prefix
 * (`Disallow: /hesap`) would also close a shop's `/hesap-makineleri`
 * category (adr/0017 Ek 2026-11-23).
 */
export const disallowLinesOf = (path: string): string[] => [
  `Disallow: ${path}$`,
  `Disallow: ${path}/`,
  `Disallow: ${path}?`,
]

/** The lines for the system pages of the languages the shop turned on besides Turkish, in their order. */
export function localeDisallowLines(enabled: readonly string[]): string[] {
  return [...new Set(enabled)].flatMap((locale) =>
    locale !== "tr" && Object.hasOwn(ROBOTS_SYSTEM_PATHS, locale)
      ? (ROBOTS_SYSTEM_PATHS[locale] ?? []).flatMap(disallowLinesOf)
      : []
  )
}
