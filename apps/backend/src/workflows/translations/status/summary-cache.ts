import { registerProcessCache } from "../../../lib/cache/process-caches"

/**
 * The "Eksik çeviriler" list's measures, kept a minute per language and
 * kind in this process (docs/24 §3 C6): the list scans every record of a
 * kind, so opening tabs and pages reads the scan once. A translation
 * write in the panel clears it, so the person who saved sees the change;
 * another server instance's copy ages out within the minute.
 */
export const SUMMARY_CACHE_MS = 60_000

interface Entry<T> {
  value: T
  at: number
}

const entries = new Map<string, Entry<unknown>>()

// A bundled HTTP run starts each spec file with nothing kept (adr/0081)
registerProcessCache(() => {
  entries.clear()
})

const keyOf = (locale: string, kind: string) => `${locale}|${kind}`

/** The kept measure, or the one `measure` makes (kept for a minute). */
export async function cachedMeasure<T>(
  locale: string,
  kind: string,
  measure: () => Promise<T>,
  now: () => number = Date.now
): Promise<T> {
  const key = keyOf(locale, kind)
  const kept = entries.get(key)
  if (kept && now() - kept.at < SUMMARY_CACHE_MS) {
    return kept.value as T
  }
  const value = await measure()
  entries.set(key, { value, at: now() })
  return value
}

/** After a translation, SEO or slug write: the next list is measured again. */
export function clearTranslationSummaryCache(): void {
  entries.clear()
}
