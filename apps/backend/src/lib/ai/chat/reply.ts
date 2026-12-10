import { MAX_REPLY_SCREENS } from "../assistant/reply"
import type { PanelScreen } from "../assistant/screens"
import type { AssistantLocale } from "../assistant/tools/types"
import { MAX_SUGGESTION_CHARS, hasUnbrokenRun, suggestionProblems } from "../gate"
import { redactPersonalData } from "../redact"
import { CHAT_TASK } from "../registry/assistant-tasks"
import { CHAT_CAPS, titleOf } from "./blocks"
import type { Block } from "./blocks"
import type { TurnData } from "./datasets"
import { refsIn } from "./names"
import type { CustomerRefs } from "./names"

/**
 * The model's words as the chat page gets them (adr/0093 §7): plain text
 * with the three marks the panel draws (a blank line, "- ", `**bold**`),
 * everything else taken out rather than drawn: tags, fences, headings,
 * anything that reads as an address, a contact detail's pattern. A
 * screen's marker (`[[key]]`) leaves the text and becomes a link the
 * panel builds, only for a screen the person sees. What is left goes
 * through the shared gate; a reply it turns down is replaced by a fixed
 * sentence and shows nothing else. A text with an unbroken run the gate
 * would refuse is turned down before any pattern reads it. Customers stay
 * under their aliases here: the reply is kept so, with the customer each
 * alias stands for beside it, and the names are put in when it is
 * answered to the person (`names.ts`).
 */

const NO_REPLY: Readonly<Record<AssistantLocale, string>> = {
  tr: "Yanıt veremedim. Sorunuzu başka sözcüklerle yazmayı deneyin.",
  en: "I could not answer that. Try asking in other words.",
}

/** A reply of tables and charts the model wrote no words for: said in one line, nothing made up. */
export const RESULTS_BELOW: Readonly<Record<AssistantLocale, string>> = {
  tr: "Sonuçlar aşağıda.",
  en: "The results are below.",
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
  /**
   * What is kept beside the blocks: the text the model is given later (a line per block
   * shown), and the customer each alias in the blocks stands for.
   */
  context: { text: string; customers?: CustomerRefs }
  /** The gate's problems when the reply was replaced; empty when it passed. */
  problems: string[]
}

export const noChatReply = (locale: AssistantLocale, problems: string[] = []): ChatReply => ({
  blocks: [{ type: "text", text: NO_REPLY[locale] }],
  context: { text: NO_REPLY[locale] },
  problems,
})

/**
 * A history note the model wrote back as its own words (`history.ts`
 * `asServerNotes`; evaluation 2026-12-03): taken out, never shown.
 */
const ECHOED_NOTE =
  /^[ \t]*(?:\[shown [^\]\n]{0,300}\]|\[choices offered: [^\]\n]{0,800}\]|\(Server note:[^)\n]{0,900}\))[ \t]*$/gim

/**
 * A tool call the model wrote as text instead of making it (a smaller model
 * does: `[[default_api:show_table{…}]]`; evaluation 2026-12-03): the line is
 * taken out, so the words around it are not refused as noise.
 */
const CALL_AS_TEXT = /^[ \t]*\[\[(?:default_api|data|functions?|tool)[:.][^\n]{0,600}$/gim

// A sentence that points at a table or a chart below it
const POINTS_AT_BLOCK =
  /aşağıdaki (?:tablo|grafik|liste)|aşağıda (?:listelen|göster|yer al)|(?:table|chart|graph|list) below|below (?:table|chart)/i

/**
 * With no table or chart shown, a sentence that points at one below is
 * false (the model said it and did not show it; evaluation 2026-12-03):
 * the sentence is taken out, the rest of the answer stays.
 */
export function withoutBlockPointers(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .split(/(?<=[.!?:])\s+/)
        .filter((sentence) => !POINTS_AT_BLOCK.test(sentence))
        .join(" ")
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/**
 * The tables and charts are drawn below the words (adr/0093 Ek 2026-12-03,
 * evaluation): a reply that points "above" to them is turned to "below".
 * Only the words that point at a block: "yukarıda(ki)" and "the table/chart
 * above"; "above 1,000 TL" stays.
 */
export function pointsBelow(text: string): string {
  return text
    .replace(
      /(^|[^\p{L}])([Yy])ukarıda(ki)?(?!\p{L})/gu,
      (_whole, before: string, y: string, ki?: string) =>
        `${before}${y === "Y" ? "A" : "a"}şağıda${ki ?? ""}`
    )
    .replace(/\b((?:table|chart|graph|list)s?) above\b/gi, "$1 below")
    .replace(/\b([Tt]he) above (table|chart|graph|list)/g, "$1 $2 below")
}

export function chatReplyOf(
  raw: string,
  turn: TurnData,
  visible: readonly PanelScreen[],
  locale: AssistantLocale
): ChatReply {
  // What the model echoed or wrote as a call is no answer: out before anything reads it
  const spoken = raw
    .slice(0, MAX_SUGGESTION_CHARS)
    .replace(ECHOED_NOTE, "")
    .replace(CALL_AS_TEXT, "")
  // Before any pattern below reads it: a run the gate refuses is refused here
  if (hasUnbrokenRun(spoken)) {
    return noChatReply(locale, ["noise"])
  }
  const byKey = new Map(visible.map((screen) => [screen.key, screen]))
  const screens: { key: string; label: string }[] = []
  const text = chatText(
    // A marker is taken out before the text is cleaned: its key is no address
    spoken.replace(MARKER, (_whole, key: string) => {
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
    // Once more on the cleaned lines: a note in backticks or tags reads as one only now
    .replace(ECHOED_NOTE, "")
    .replace(/\n{3,}/g, "\n\n")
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
  // Blocks with no words: the fixed line above them, never a summary the server makes up
  const said =
    words.trim() === "" && turn.blocks.length > 0
      ? RESULTS_BELOW[locale]
      : turn.blocks.length > 0
        ? pointsBelow(text)
        : withoutBlockPointers(text)
  // Every sentence pointed at a block not shown: no empty bubble, the fixed sentence
  if (said === "" && turn.blocks.length === 0 && screens.length === 0) {
    return noChatReply(locale, ["empty"])
  }
  const blocks: Block[] = [
    ...(said === "" ? [] : [{ type: "text" as const, text: said }]),
    ...turn.blocks,
    ...(screens.length === 0 ? [] : [{ type: "screens" as const, screens }]),
  ]
  const context = [said, ...turn.shown].filter((part) => part !== "").join("\n")
  const customers = refsIn(blocks, turn.customers)
  return {
    blocks,
    context: {
      text: Array.from(context).slice(0, MAX_CONTEXT_CHARS).join(""),
      ...(Object.keys(customers).length === 0 ? {} : { customers }),
    },
    problems: [],
  }
}

/**
 * What is wrong with a title the model wrote for a table or a chart; an
 * empty list passes. A title is drawn as it is, so it is held to the
 * reply's own rules: nothing the cleaning would take out (a tag, an
 * address, a contact detail's pattern, a mark) and nothing the gate
 * refuses.
 */
export function titleProblems(raw: string): string[] {
  const title = titleOf(raw)
  if (hasUnbrokenRun(title)) {
    return ["noise"]
  }
  if (/[*_`[\]<>|#]/.test(title) || chatText(title, CHAT_CAPS.title) !== title) {
    return ["markup"]
  }
  return suggestionProblems(CHAT_TASK, title)
}
