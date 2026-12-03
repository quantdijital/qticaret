import type { StoredMessage } from "../assistant/conversation"

/**
 * The earlier conversation as the model is given it (adr/0093 §5): each
 * kept message's `model_context` (the plain text, a line per table or
 * chart shown; customers under their aliases), never its blocks. The
 * last messages only, within a budget of characters, starting at one of
 * the person's.
 */

/** Messages read back for the model at most. */
export const HISTORY_MESSAGES = 24
/** Characters of them at most; the oldest go first. */
export const HISTORY_CHARS = 24_000
/** Messages a conversation holds; past this a new one is started. */
export const MAX_CONVERSATION_MESSAGES = 400

export interface KeptMessage {
  role: string
  model_context: unknown
}

const textOf = (context: unknown): string | null => {
  if (typeof context !== "object" || context === null) {
    return null
  }
  const text = (context as Record<string, unknown>)["text"]
  return typeof text === "string" && text !== "" ? text : null
}

/** A kept line of what was shown (`present.ts` `shownLine`). */
const SHOWN_LINE = /^\[shown ([a-z ]{1,20}) of ([a-z_]{1,60}): [^\]\n]{0,300}\]$/gm

/** A kept line of the choices a name fitted (`actions/choices.ts` `choicesLine`). */
const CHOICES_LINE = /^\[choices offered: ([^\]()\n]{1,800})\]$/gm

/**
 * The kept "[shown table of x: …]" lines as notes the model reads as the
 * server's, not as words of its own to repeat (evaluation 2026-12-03:
 * a model copied the line into its answer in place of showing a table).
 */
export const asServerNotes = (text: string): string =>
  text
    .replace(
      SHOWN_LINE,
      (_line, kind: string, name: string) =>
        `(Server note: a ${kind} of ${name} was shown under this answer.)`
    )
    .replace(
      CHOICES_LINE,
      (_line, choices: string) =>
        `(Server note: these choices were offered as buttons, each line = its id: ${choices}. When the person picks one, use its id.)`
    )

export function historyOf(
  messages: readonly KeptMessage[],
  limits: { messages: number; chars: number } = {
    messages: HISTORY_MESSAGES,
    chars: HISTORY_CHARS,
  }
): StoredMessage[] {
  const kept: StoredMessage[] = []
  let room = limits.chars
  for (const message of messages.slice(-limits.messages).reverse()) {
    const text = textOf(message.model_context)
    if (text === null || (message.role !== "user" && message.role !== "assistant")) {
      continue
    }
    if (text.length > room) {
      break
    }
    room -= text.length
    kept.unshift({
      role: message.role,
      content: message.role === "assistant" ? asServerNotes(text) : text,
    })
  }
  const start = kept.findIndex((message) => message.role === "user")
  return start === -1 ? [] : kept.slice(start)
}
