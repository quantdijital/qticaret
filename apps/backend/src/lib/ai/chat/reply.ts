import { MAX_REPLY_SCREENS } from "../assistant/reply"
import type { PanelScreen } from "../assistant/screens"
import type { AssistantLocale } from "../assistant/tools/types"
import { MAX_SUGGESTION_CHARS, suggestionProblems } from "../gate"
import { redactPersonalData } from "../redact"
import { CHAT_TASK } from "../registry/assistant-tasks"
import type { Block } from "./blocks"
import { ALIAS_IN_TEXT } from "./datasets"
import type { TurnData } from "./datasets"

/**
 * The model's words as the chat page gets them (adr/0093 §7): plain text
 * with the three marks the panel draws (a blank line, "- ", `**bold**`),
 * everything else taken out rather than drawn: tags, fences, headings,
 * anything that reads as an address, a contact detail's pattern. A
 * screen's marker (`[[key]]`) leaves the text and becomes a link the
 * panel builds, only for a screen the person sees. What is left goes
 * through the shared gate; a reply it turns down is replaced by a fixed
 * sentence and shows nothing else. Customers' aliases are turned into
 * their names last, for the person only: what the model is given on a
 * later turn (`context`) keeps the aliases.
 */

const NO_REPLY: Readonly<Record<AssistantLocale, string>> = {
  tr: "Yanıt veremedim. Sorunuzu başka sözcüklerle yazmayı deneyin.",
  en: "I could not answer that. Try asking in other words.",
}

const MARKER = /\[\[([^[\]\n]{1,100})\]\]/g
const TAG = /<\/?[a-z][^<>]*>/gi
const FENCE = /^```[\w-]*$/
const HEADING = /^#{1,6}\s+/
const BULLET = /^(?:[*•·–—]|-)\s+/
const RULE = /^[\s:|-]{3,}$/
// What the gate reads as a link: an address, a host, an at sign, `word.word`
const ADDRESS = /\S*:\/\/\S*|\bwww\.\S*/gi
const DOTTED = /([\p{L}\d-]{2,})\.(?=[a-z]{2,}\b)/giu
const SYMBOL_RUN = /([!?$%#@~^=+])\1+/g
/** What the model is given of a reply on a later turn, at most. */
export const MAX_CONTEXT_CHARS = 8_000

function cleanLine(raw: string): string {
  // Contact details first, while an address still reads as one
  let line = redactPersonalData(raw.replace(TAG, " ").replace(/&nbsp;/gi, " "))
    .replaceAll("[…]", "…")
    .trim()
    .replace(HEADING, "")
    .replace(/`/g, "")
    .replace(/__/g, "")
  if (line.startsWith("|") && line.endsWith("|")) {
    line = line
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim())
      .join(" · ")
  }
  const item = BULLET.test(line)
  const body = (item ? line.replace(BULLET, "") : line)
    .replace(ADDRESS, " ")
    .replace(DOTTED, "$1. ")
    .replace(SYMBOL_RUN, "$1")
    .replace(/[ \t]+/g, " ")
    .trim()
  return item && body !== "" ? `- ${body}` : body
}

/** The model's answer as the text the panel draws; markers still in it. */
export function chatText(raw: string, maxLength: number): string {
  const lines: string[] = []
  for (const each of raw.slice(0, MAX_SUGGESTION_CHARS).split("\n")) {
    const trimmed = each.trim()
    // A code fence, a table's rule or a divider is no line of the answer
    if (FENCE.test(trimmed) || RULE.test(trimmed)) {
      continue
    }
    const line = cleanLine(trimmed)
    // One blank line between paragraphs, none at the start
    if (line === "" && (lines.length === 0 || lines[lines.length - 1] === "")) {
      continue
    }
    lines.push(line)
  }
  const text = lines.join("\n").trim().replace(/@/g, " ")
  const chars = Array.from(text)
  if (chars.length <= maxLength) {
    return text
  }
  // Cut at the last line that fits, so no sentence is left half said
  const cut = chars.slice(0, maxLength).join("")
  const end = cut.lastIndexOf("\n")
  return `${(end > maxLength / 2 ? cut.slice(0, end) : cut).trimEnd()}…`
}

export interface ChatReply {
  /** The reply as the panel draws it. */
  blocks: Block[]
  /** What the model is given of it later: the text with aliases, a line per block shown. */
  context: { text: string }
  /** The gate's problems when the reply was replaced; empty when it passed. */
  problems: string[]
}

export const noChatReply = (locale: AssistantLocale, problems: string[] = []): ChatReply => ({
  blocks: [{ type: "text", text: NO_REPLY[locale] }],
  context: { text: NO_REPLY[locale] },
  problems,
})

export function chatReplyOf(
  raw: string,
  turn: TurnData,
  visible: readonly PanelScreen[],
  locale: AssistantLocale
): ChatReply {
  const byKey = new Map(visible.map((screen) => [screen.key, screen]))
  const screens: { key: string; label: string }[] = []
  const text = chatText(
    // A marker is taken out before the text is cleaned: its key is no address
    raw.slice(0, MAX_SUGGESTION_CHARS).replace(MARKER, (_whole, key: string) => {
      const screen = byKey.get(key.trim())
      if (
        screen !== undefined &&
        screens.length < MAX_REPLY_SCREENS &&
        !screens.some((each) => each.key === screen.key)
      ) {
        screens.push({ key: screen.key, label: screen.label })
      }
      return ""
    }),
    CHAT_TASK.maxLength
  )
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
  // A reply of blocks alone still says something; the gate reads the words without their marks
  const words = text.replace(/\*/g, "")
  if (words.trim() === "" && turn.blocks.length === 0 && screens.length === 0) {
    return noChatReply(locale, ["empty"])
  }
  const problems = words.trim() === "" ? [] : suggestionProblems(CHAT_TASK, words)
  if (problems.length > 0) {
    return noChatReply(locale, problems)
  }
  const shown = text.replace(ALIAS_IN_TEXT, (alias) => turn.aliases.get(alias) ?? alias)
  const blocks: Block[] = [
    ...(shown === "" ? [] : [{ type: "text" as const, text: shown }]),
    ...turn.blocks,
    ...(screens.length === 0 ? [] : [{ type: "screens" as const, screens }]),
  ]
  const context = [text, ...turn.shown].filter((part) => part !== "").join("\n")
  return {
    blocks,
    context: { text: Array.from(context).slice(0, MAX_CONTEXT_CHARS).join("") },
    problems: [],
  }
}
