import type { MedusaContainer } from "@medusajs/framework/types"
import { registerProcessCache } from "../../lib/cache/process-caches"
import type { ContentDoc } from "../../lib/content"
import { ORDER_KINDS, translationStarterOf } from "../../lib/legal"
import type { LegalKind } from "../../lib/legal"
import { STOREFRONT_LOCALES } from "../../lib/seo/locales"
import { LEGAL_MODULE } from "../../modules/legal"
import type LegalModuleService from "../../modules/legal/service"

type Container = Pick<MedusaContainer, "resolve">

const legal = (container: Container) => container.resolve<LegalModuleService>(LEGAL_MODULE)

/**
 * Legal texts in another language (docs/24 E1, adr/0089 §1): a language
 * row translates one Turkish version (`source_id`, same kind and version).
 * The text a shopper reads in a language is the approved row of the
 * Turkish version in force; when the Turkish text is published again, the
 * language has none until its row for the new version is written and
 * approved (the contract must say what the Turkish one says).
 */

export type LegalRow = Awaited<ReturnType<LegalModuleService["listLegalDocuments"]>>[number]

/**
 * A Turkish version's rows in a language: the approved text (served,
 * never rewritten) and the one being written (draft or waiting for
 * review), at most one of each; editing an approved text opens the second.
 */
export async function translationRowsOf(
  container: Container,
  sourceId: string,
  locale: string
): Promise<{ approved: LegalRow | null; working: LegalRow | null }> {
  const rows = await legal(container).listLegalDocuments(
    { source_id: sourceId, locale },
    { take: 2 }
  )
  return {
    approved: rows.find((row) => row.translation_status === "approved") ?? null,
    working: rows.find((row) => row.translation_status !== "approved") ?? null,
  }
}

/** A Turkish version's row in a language as the panel edits it: the one being written, else the approved one. */
export async function translationOf(
  container: Container,
  sourceId: string,
  locale: string
): Promise<LegalRow | null> {
  const { approved, working } = await translationRowsOf(container, sourceId, locale)
  return working ?? approved
}

/** Rows by id in any language: the texts a consent names (a language row's id among them). */
export async function documentsAnyLanguage(container: Container, ids: string[]) {
  if (ids.length === 0) {
    return []
  }
  // Naming `locale` keeps the list from narrowing to source rows (`listSourceRowsOnly`)
  return legal(container).listLegalDocuments({ id: ids, locale: [...STOREFRONT_LOCALES] })
}

/**
 * The rows a consent names, retired ones included (an approved language
 * row replaced since): an order keeps the text that was accepted.
 */
export async function acceptedDocumentsOf(container: Container, ids: string[]) {
  if (ids.length === 0) {
    return []
  }
  return legal(container).listLegalDocuments(
    { id: ids, locale: [...STOREFRONT_LOCALES] },
    { withDeleted: true }
  )
}

/**
 * The text a shopper reads in `locale`: the Turkish version in force and
 * its approved row in that language; null when either is missing.
 */
export async function servedTranslation(
  container: Container,
  kind: LegalKind,
  locale: string
): Promise<{ source: LegalRow; translation: LegalRow } | null> {
  const source = await legal(container).versionOf(kind, "published")
  if (!source) {
    return null
  }
  const { approved } = await translationRowsOf(container, source.id, locale)
  return approved ? { source, translation: approved } : null
}

/**
 * The kinds a sale in `locale` still lacks a text for (docs/24 E1, D1 "Ön
 * koşul"): the order contracts (pre-information form, distance sales
 * contract) whose Turkish version in force has no approved row in it.
 */
export async function legalTranslationGaps(
  container: Container,
  locale: string,
  kinds: readonly LegalKind[] = [...ORDER_KINDS]
): Promise<LegalKind[]> {
  const served = await Promise.all(kinds.map((kind) => servedTranslation(container, kind, locale)))
  return kinds.filter((_, index) => served[index] === null)
}

/**
 * Whether the shop may sell in English (docs/24 D1 "Ön koşul"): the
 * English pre-information form and distance sales contract exist for the
 * Turkish versions in force and are approved. The "Yurt dışı satış"
 * setting's gate (`workflows/international/gate.ts`) calls this.
 */
export async function englishLegalReady(container: Container): Promise<boolean> {
  return (await legalTranslationGaps(container, "en")).length === 0
}

/** How long a process keeps a language's gaps for the checkout (`cachedLegalTranslationGaps`). */
export const LEGAL_GAPS_CACHE_MS = 60_000

const keptGaps = new Map<string, { value: LegalKind[]; at: number }>()

// A bundled HTTP run starts each spec file with nothing kept (adr/0081)
registerProcessCache(() => {
  keptGaps.clear()
})

/**
 * `legalTranslationGaps` of the order contracts kept a minute in this
 * process: every payment of a foreign-currency cart asks (security review
 * of PR #550, M1). A Turkish text published or a language row saved here
 * clears it (`clearLegalGapsCache`); another instance's copy ages out
 * within the minute.
 */
export async function cachedLegalTranslationGaps(
  container: Container,
  locale: string,
  now: () => number = Date.now
): Promise<LegalKind[]> {
  const kept = keptGaps.get(locale)
  if (kept && now() - kept.at < LEGAL_GAPS_CACHE_MS) {
    return kept.value
  }
  const value = await legalTranslationGaps(container, locale)
  keptGaps.set(locale, { value, at: now() })
  return value
}

/** After a Turkish text's publication or a language row's write (or their undoing). */
export function clearLegalGapsCache(): void {
  keptGaps.clear()
}

const iso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null

/**
 * A kind in a language, as the panel's language tab reads it: the Turkish
 * version in force it translates, its row in the language, the text of the
 * language's latest row for an earlier version (to start from) and whether
 * the platform has a starter in that language.
 */
export async function legalTranslation(container: Container, kind: LegalKind, locale: string) {
  const service = legal(container)
  const [source, rows] = await Promise.all([
    service.versionOf(kind, "published"),
    service.listLegalDocuments({ kind, locale }, { order: { version: "DESC" }, take: 5 }),
  ])
  // The text being written first; the approved one keeps being served meanwhile
  const ofSource = source ? rows.filter((row) => row.source_id === source.id) : []
  const own = ofSource.find((row) => row.translation_status !== "approved") ?? ofSource[0] ?? null
  const earlier = rows.find((row) => row.source_id !== source?.id) ?? null
  return {
    kind,
    locale,
    source: source
      ? {
          id: source.id,
          version: source.version,
          title: source.title,
          published_at: iso(source.published_at),
        }
      : null,
    translation: own
      ? {
          id: own.id,
          version: own.version,
          title: own.title,
          body: own.body as unknown as ContentDoc,
          translation_status: own.translation_status,
          updated_at: iso(own.updated_at),
          approved_at: iso(own.published_at),
        }
      : null,
    previous: earlier
      ? {
          version: earlier.version,
          title: earlier.title,
          body: earlier.body as unknown as ContentDoc,
        }
      : null,
    has_starter: translationStarterOf(kind, locale) !== null,
  }
}
