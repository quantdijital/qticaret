import type { StaffRole } from "../../staff/permissions"
import type { Block } from "../chat/blocks"
import type { TurnData } from "../chat/datasets"

/**
 * Whether the chat offers notes at all. On since the panel's chat draws a
 * `note_suggestion` block as a card the person saves or turns down; off,
 * the model never sees `suggest_note` and the routes take no note as the
 * assistant's.
 */
const READY: Readonly<Record<"chat", boolean>> = { chat: true }
export const NOTE_SUGGESTIONS_ON = READY.chat

/** Who writes the shop's notes (adr/0093 Ek 2026-12-06): the routes' own rule, as the panel's. */
export const NOTE_WRITERS: readonly StaffRole[] = ["owner", "admin"]

export const mayWriteNotes = (role: StaffRole): boolean => NOTE_WRITERS.includes(role)

/**
 * The reply's blocks with the turn's offered note, when there is one and
 * the person may keep it: before the screen links, which always close a
 * reply. Another role gets no block, whatever the model did.
 */
export function withNoteSuggestion(blocks: Block[], turn: TurnData, role: StaffRole): Block[] {
  if (turn.noteSuggestion === null || !mayWriteNotes(role)) {
    return blocks
  }
  const note: Block = { type: "note_suggestion", text: turn.noteSuggestion }
  const links = blocks.filter((block) => block.type === "screens")
  return [...blocks.filter((block) => block.type !== "screens"), note, ...links]
}
