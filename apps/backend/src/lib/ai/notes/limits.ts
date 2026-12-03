import { isCleanText } from "../../security/text"
import { hasPersonalData } from "../redact"

/**
 * "Mağaza notları" (adr/0093 Ek 2026-12-06): the shop's short notes the
 * chat and the side assistant read on every turn. The limits keep the
 * part they take of the model's context small (30 notes, 4,000
 * characters in all: about a thousand tokens), and the server holds them
 * whatever the panel sends. A note is the shop's preference, never a
 * store of customers' data: a text the pattern filter catches (an
 * e-mail, a phone, an IBAN, a card, a TCKN) is refused, not cleaned.
 */
export const NOTE_LIMITS = {
  /** Characters (code points) one note holds. */
  text: 300,
  /** Notes a shop keeps. */
  count: 30,
  /** Characters all its notes hold together. */
  total: 4_000,
} as const

export const NOTE_SOURCES = ["person", "assistant"] as const
export type NoteSource = (typeof NOTE_SOURCES)[number]

export const NOTE_ERRORS = {
  invalid: "ai.note_text_invalid",
  tooLong: "ai.note_too_long",
  personal: "ai.note_personal_data",
  full: "ai.notes_full",
  totalFull: "ai.notes_total_full",
  notFound: "ai.note_not_found",
} as const

export type NoteError = (typeof NOTE_ERRORS)[keyof typeof NOTE_ERRORS]

export const noteLength = (text: string): number => Array.from(text).length

/**
 * The note as it is kept: its whitespace folded to single spaces, trimmed;
 * or why it is not kept. One line: a note is a sentence or two, and a
 * line break in it would read as a new part of the model's context.
 *
 * Read in one form (NFKC: a full-width digit is its digit), with no
 * invisible format character and no angle bracket (PR #700 review): so
 * the personal-data patterns see what a reader sees, and a note can
 * neither close the fence it is given to the model in nor write a tag
 * of its own.
 */
export function noteTextOf(raw: string): { text: string } | { error: NoteError } {
  const text = raw.normalize("NFKC").replace(/\s+/g, " ").trim()
  if (text === "" || !isCleanText(text) || /[<>\p{Cf}]/u.test(text)) {
    return { error: NOTE_ERRORS.invalid }
  }
  if (noteLength(text) > NOTE_LIMITS.text) {
    return { error: NOTE_ERRORS.tooLong }
  }
  if (hasPersonalData(text)) {
    return { error: NOTE_ERRORS.personal }
  }
  return { text }
}

/**
 * Whether the shop's notes stay within their limits with `text` added
 * (`replacing` the note it takes the place of, on an edit); null when so.
 */
export function notesLimitError(
  kept: readonly { id: string; text: string }[],
  text: string,
  replacing: string | null
): NoteError | null {
  const others = kept.filter((note) => note.id !== replacing)
  if (replacing === null && others.length >= NOTE_LIMITS.count) {
    return NOTE_ERRORS.full
  }
  const total = others.reduce((sum, note) => sum + noteLength(note.text), noteLength(text))
  return total > NOTE_LIMITS.total ? NOTE_ERRORS.totalFull : null
}
