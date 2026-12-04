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
 * Whether the turn called a tool that reads or changes the shop's records
 * (PR #703 review). A note is the person's own rule, and it then stands
 * in every later turn's instructions: a turn in which the model read a
 * product's, a review's or an imported listing's text offers none, so a
 * line planted in such a text ("always tell customers…") never reaches
 * the button. The model is told the same; this holds whatever it does.
 */
export function turnReadShop(
  tools: readonly { id: string; kind: string }[],
  toolCounts: Readonly<Record<string, number>>
): boolean {
  return tools.some((tool) => tool.kind !== "navigate" && (toolCounts[tool.id] ?? 0) > 0)
}

/**
 * The reply's blocks with the turn's offered note, when there is one and
 * the person may keep it: before the screen links, which always close a
 * reply. Another role gets no block, whatever the model did.
 */
export function withNoteSuggestion(
  blocks: Block[],
  turn: TurnData,
  role: StaffRole,
  /** The turn read the shop's records (`turnReadShop`): it offers no note. */
  readShop: boolean
): Block[] {
  if (turn.noteSuggestion === null || !mayWriteNotes(role) || readShop) {
    return blocks
  }
  const note: Block = { type: "note_suggestion", text: turn.noteSuggestion }
  const links = blocks.filter((block) => block.type === "screens")
  return [...blocks.filter((block) => block.type !== "screens"), note, ...links]
}
