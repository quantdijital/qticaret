/** A flag that works only while another is on (the catalog save checks both, adr/0076). */
export const FEATURE_REQUIRES: Readonly<Record<string, string>> = {
  "catalog.booking": "catalog.non_physical",
}

/**
 * The backend's flags no entry switches: the platform's own (adr/0012),
 * which the shop reads but never turns (foreign sales on the International
 * entry, a rejected exchange rate the platform accepts).
 */
export const PLATFORM_ONLY_FLAGS = [
  "sales.international_ready",
  "exchange_rates.accept_rate_jump",
] as const

/** Lower-cased for a Turkish search ("İ" and "I" fold as Turkish does). */
const fold = (text: string) => text.toLocaleLowerCase("tr")

/** Whether the words hold every word of the search. */
export function matchesSearch(words: readonly string[], search: string): boolean {
  const terms = fold(search).split(/\s+/).filter(Boolean)
  const haystack = fold(words.join(" "))
  return terms.every((term) => haystack.includes(term))
}
