import type { AcceptedDocument } from "../../modules/legal/service"

/**
 * Which language's text a consent names, and whether it still stands
 * (docs/24 E1): a shopper accepts each order contract in the language the
 * checkout showed it in. The Turkish version in force is what is required;
 * its approved language row may stand in for it. Pure: the caller reads
 * the rows.
 */

/** A Turkish version a checkout needs accepted. */
export interface RequiredContract {
  id: string
  kind: string
  version: number
  body_hash: string | null
}

/** A language row of one of them, as stored. */
export interface LanguageRow {
  id: string
  source_id: string | null
  locale: string
  translation_status: string
  body_hash: string | null
}

/**
 * A contract the storefront showed: its kind, its version, its language
 * (Turkish if none) and the hash of the text it was served with (the cart
 * contract route gives it). A text in another language is accepted only
 * with its hash: an approved language row is replaced by a new one when
 * edited, and a shopper accepts the words they were shown.
 */
export interface SentContract {
  kind: string
  version: number
  locale?: string | undefined
  body_hash?: string | undefined
}

const DEFAULT_LOCALE = "tr"

/**
 * What a consent records for the contracts sent, or null when they are not
 * exactly those required now: each kind once, at the version in force, in
 * Turkish or in a language whose approved row of that version exists
 * (`rows`, by the Turkish version's id) with the very text sent
 * (`body_hash`, required there; for Turkish checked only when sent: a
 * published Turkish version never changes).
 */
export function acceptedEntries(
  required: readonly RequiredContract[],
  sent: readonly SentContract[],
  rows: ReadonlyMap<string, LanguageRow | null>
): AcceptedDocument[] | null {
  const byKind = new Map(sent.map((each) => [each.kind, each]))
  if (byKind.size !== sent.length || byKind.size !== required.length) {
    return null
  }
  const entries: AcceptedDocument[] = []
  for (const document of required) {
    const shown = byKind.get(document.kind)
    if (shown?.version !== document.version) {
      return null
    }
    const locale = shown.locale ?? DEFAULT_LOCALE
    if (locale === DEFAULT_LOCALE) {
      if (shown.body_hash !== undefined && shown.body_hash !== document.body_hash) {
        return null
      }
      entries.push({
        kind: document.kind,
        version: document.version,
        document_id: document.id,
        body_hash: document.body_hash,
        locale,
        source_id: null,
      })
      continue
    }
    const row = rows.get(document.id) ?? null
    if (
      row?.locale !== locale ||
      row.translation_status !== "approved" ||
      !row.body_hash ||
      shown.body_hash !== row.body_hash
    ) {
      return null
    }
    entries.push({
      kind: document.kind,
      version: document.version,
      document_id: row.id,
      body_hash: row.body_hash,
      locale,
      source_id: document.id,
    })
  }
  return entries
}

/**
 * Whether what the consent records still covers every contract required
 * now: the Turkish version itself, or its language row unchanged since
 * (still approved, the same text: a row approved again with other words
 * is accepted anew). `rows` holds the language rows the consent names.
 */
export function consentStands(
  required: readonly RequiredContract[],
  accepted: readonly AcceptedDocument[],
  rows: ReadonlyMap<string, LanguageRow>
): boolean {
  return required.every((document) =>
    accepted.some((each) => {
      if (each.document_id === document.id) {
        return true
      }
      if (each.source_id !== document.id) {
        return false
      }
      const row = rows.get(each.document_id)
      return (
        row?.source_id === document.id &&
        row.translation_status === "approved" &&
        row.body_hash === each.body_hash
      )
    })
  )
}
