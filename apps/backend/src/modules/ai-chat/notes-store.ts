import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  generateEntityId,
} from "@medusajs/framework/utils"
import { NOTE_ERRORS, noteTextOf, notesLimitError } from "../../lib/ai/notes/limits"
import type { NoteSource } from "../../lib/ai/notes/limits"
import { managerOf } from "./actions-store"
import { AiChatScheduleStore } from "./schedule-store"

export interface ShopNoteRow {
  id: string
  text: string
  source: NoteSource
  created_by: string | null
  updated_by: string | null
  created_at: Date | string
  updated_at: Date | string
}

const NOTE_COLUMNS = "id, text, source, created_by, updated_by, created_at, updated_at"

// One writer at a time: the count and the total are checked against what is there
const LOCK_NOTES = `SELECT pg_advisory_xact_lock(hashtext('ai_shop_note'))`

const refused = (key: string) => new MedusaError(MedusaError.Types.INVALID_DATA, key)

/** The text as kept, or the refusal: whitespace folded, its length and personal data checked. */
function keptText(raw: string): string {
  const checked = noteTextOf(raw)
  if ("error" in checked) {
    throw refused(checked.error)
  }
  return checked.text
}

/**
 * "Mağaza notları" (adr/0093 Ek 2026-12-06): the shop's notes, one list
 * for the whole shop (not a person's). A write takes a transaction lock,
 * so two at once cannot pass the 30-note and 4,000-character limits
 * together. Rows are deleted for good.
 */
export class AiChatNotesStore extends AiChatScheduleStore {
  /** The shop's notes, the oldest first: the order they are given to the model. */
  @InjectManager()
  async listNotes(@MedusaContext() sharedContext: Context = {}): Promise<ShopNoteRow[]> {
    return managerOf(sharedContext).execute<ShopNoteRow[]>(
      `SELECT ${NOTE_COLUMNS} FROM ai_shop_note
        WHERE deleted_at IS NULL ORDER BY created_at ASC, id ASC`
    )
  }

  @InjectTransactionManager()
  async addNote(
    input: { text: string; source: NoteSource; user_id: string | null },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ShopNoteRow> {
    const text = keptText(input.text)
    const manager = managerOf(sharedContext)
    await manager.execute(LOCK_NOTES)
    const kept = await manager.execute<{ id: string; text: string }[]>(
      `SELECT id, text FROM ai_shop_note WHERE deleted_at IS NULL`
    )
    const over = notesLimitError(kept, text, null)
    if (over !== null) {
      throw refused(over)
    }
    const now = new Date()
    const [row] = await manager.execute<ShopNoteRow[]>(
      `INSERT INTO ai_shop_note (id, text, source, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING ${NOTE_COLUMNS}`,
      [
        generateEntityId(undefined, "ainote"),
        text,
        input.source,
        input.user_id,
        input.user_id,
        now,
        now,
      ]
    )
    if (row === undefined) {
      throw new Error("ai_shop_note was not written")
    }
    return row
  }

  /** A note's text changed; `before` is the row as it was (for the step's compensation). */
  @InjectTransactionManager()
  async updateNote(
    input: { id: string; text: string; user_id: string | null },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ before: ShopNoteRow; after: ShopNoteRow }> {
    const text = keptText(input.text)
    const manager = managerOf(sharedContext)
    await manager.execute(LOCK_NOTES)
    const kept = await manager.execute<ShopNoteRow[]>(
      `SELECT ${NOTE_COLUMNS} FROM ai_shop_note WHERE deleted_at IS NULL`
    )
    const before = kept.find((note) => note.id === input.id)
    if (before === undefined) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, NOTE_ERRORS.notFound)
    }
    const over = notesLimitError(kept, text, input.id)
    if (over !== null) {
      throw refused(over)
    }
    const [after] = await manager.execute<ShopNoteRow[]>(
      `UPDATE ai_shop_note SET text = ?, updated_by = ?, updated_at = now()
        WHERE id = ? AND deleted_at IS NULL RETURNING ${NOTE_COLUMNS}`,
      [text, input.user_id, input.id]
    )
    if (after === undefined) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, NOTE_ERRORS.notFound)
    }
    return { before, after }
  }

  /** A note deleted for good; the row it was, or null when there was none. */
  @InjectTransactionManager()
  async removeNote(
    id: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ShopNoteRow | null> {
    const [row] = await managerOf(sharedContext).execute<ShopNoteRow[]>(
      `DELETE FROM ai_shop_note WHERE id = ? RETURNING ${NOTE_COLUMNS}`,
      [id]
    )
    return row ?? null
  }

  /** A row put back as it was (a step's compensation): its text, authors and times. */
  @InjectTransactionManager()
  async restoreNote(row: ShopNoteRow, @MedusaContext() sharedContext: Context = {}): Promise<void> {
    await managerOf(sharedContext).execute(
      `INSERT INTO ai_shop_note (id, text, source, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET text = EXCLUDED.text, updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at, deleted_at = NULL`,
      [
        row.id,
        row.text,
        row.source,
        row.created_by,
        row.updated_by,
        new Date(row.created_at),
        new Date(row.updated_at),
      ]
    )
  }
}
