import type { LegalKind } from "../../lib/legal"
import type { TranslationStatus } from "../../lib/translations/status"
import type LegalModuleService from "../../modules/legal/service"
import type { LegalRow } from "./translations"

/**
 * How a person's save writes a language row (docs/24 E1): an approved row
 * is never rewritten, as a published Turkish version is not. A consent
 * names the approved row it accepted (its id and `body_hash`), so editing
 * it writes a second row of the same Turkish version and language, the
 * one being written (draft or waiting for review), while the approved one
 * keeps being served. Approving a text retires (soft-deletes) the
 * approved row before: a consent naming it no longer stands and the
 * shopper accepts the new words; an order's copy still finds it.
 */

/** The values a save writes (`translationValues`). */
export interface TranslationValues {
  title: string
  body: Record<string, unknown>
  translation_status: TranslationStatus
  body_hash: string | null
  published_at: Date | null
  published_by: string | null
}

/** What a save changed, for its undo. */
export interface TranslationUndo {
  /** The row the save made: deleted. */
  created: string | null
  /** The row being written that the save rewrote, with its values before. */
  updated: { id: string; before: TranslationValues } | null
  /** The approved row the save retired: restored. */
  retired: string | null
}

type Service = Pick<
  LegalModuleService,
  | "createLegalDocuments"
  | "updateLegalDocuments"
  | "softDeleteLegalDocuments"
  | "restoreLegalDocuments"
  | "deleteLegalDocuments"
>

const valuesOf = (row: LegalRow): TranslationValues => ({
  title: row.title,
  body: row.body,
  translation_status: row.translation_status,
  body_hash: row.body_hash,
  published_at: row.published_at ? new Date(row.published_at) : null,
  published_by: row.published_by,
})

/** Writes a save over a version's `current` rows in its language (`translationRowsOf`). */
export async function writeTranslation(
  service: Service,
  current: { approved: LegalRow | null; working: LegalRow | null },
  create: {
    kind: LegalKind
    version: number
    locale: string
    source_id: string
    created_by: string | null
  },
  values: TranslationValues
) {
  const undo: TranslationUndo = { created: null, updated: null, retired: null }
  // One approved row per language: the one before goes first
  if (values.translation_status === "approved" && current.approved) {
    await service.softDeleteLegalDocuments([current.approved.id])
    undo.retired = current.approved.id
  }
  if (current.working) {
    const saved = await service.updateLegalDocuments({ id: current.working.id, ...values })
    undo.updated = { id: current.working.id, before: valuesOf(current.working) }
    return { saved, undo }
  }
  const saved = await service.createLegalDocuments({ ...create, ...values })
  undo.created = saved.id
  return { saved, undo }
}

/** Puts back what `writeTranslation` changed: the row being written first, then the approved one. */
export async function undoTranslation(service: Service, undo: TranslationUndo) {
  if (undo.created) {
    await service.deleteLegalDocuments([undo.created])
  }
  if (undo.updated) {
    await service.updateLegalDocuments({ id: undo.updated.id, ...undo.updated.before })
  }
  if (undo.retired) {
    await service.restoreLegalDocuments([undo.retired])
  }
}
