import { z } from "@medusajs/framework/zod"
import { NOTE_LIMITS, NOTE_SOURCES } from "../../../../lib/ai/notes/limits"

/** A note's id as the module makes it (`ainote_` and a ULID). */
export const SHOP_NOTE_ID = /^ainote_[0-9A-Za-z]{20,40}$/

// Whitespace is folded by the store before the 300 is counted: room for a pasted line's spaces
const noteText = z
  .string()
  .min(1)
  .max(NOTE_LIMITS.text * 2)

/**
 * `POST /admin/ai/notes` (adr/0093 Ek 2026-12-06): a note's text and
 * where it came from (`assistant`: kept from the chat's offer). Who wrote
 * it is the signed-in person; nothing else is read.
 */
export const AdminPostShopNote = z
  .object({ text: noteText, source: z.enum(NOTE_SOURCES).default("person") })
  .strict()
export type AdminPostShopNoteType = z.infer<typeof AdminPostShopNote>

/** `POST /admin/ai/notes/:id`: the note's new text. */
export const AdminUpdateShopNote = z.object({ text: noteText }).strict()
export type AdminUpdateShopNoteType = z.infer<typeof AdminUpdateShopNote>
