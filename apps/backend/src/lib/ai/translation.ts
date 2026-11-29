import { z } from "@medusajs/framework/zod"
import { hasSymbolRun } from "../seo/advisor/text"
import { isCleanText } from "../security/text"
import { readsAsLink } from "../text/link-like"
import { MAX_UNBROKEN_RUN } from "./gate"
import { buildPrompt } from "./prompt"
import type { PromptMessages } from "./prompt"
import { hasPersonalData } from "./redact"
import {
  TRANSLATION_MAX_SEGMENTS,
  TRANSLATION_SEGMENT_MAX_LENGTH,
  TRANSLATION_SOURCE_MAX_CHARS,
} from "./registry/translation-tasks"

/**
 * A record's translation (docs/24 C7) as the service sees it and as its
 * answer is held. What is sent: the target language's name and numbered
 * segments (`t1`, `t2`, …), the source's texts only; the server keeps
 * which segment is which field or document place. The answer is data,
 * never trusted: one JSON object `{"segments": {"t1": "…"}}`, `.strict()`,
 * every code sent exactly once and no other. Each translated segment is
 * held against its own source: markup, a link or an address, personal
 * data, a masked value, a run of symbols or an unbroken string the source
 * did not have refuse the whole answer, as an empty or far longer one
 * does. A refused answer writes nothing; a passing one still goes through
 * the field's own validators (the same a person's save uses) and waits for
 * a person's approval (K14).
 */

export const TRANSLATION_TARGET_FIELD = "target_language"
export const TRANSLATION_SEGMENTS_FIELD = "segments"

/** What an answer is held against: the segments sent, by code, as the server holds them. */
export interface TranslationAllowed {
  kind: "translation"
  segments: Record<string, string>
}

export type TranslationResult = { segments: Record<string, string> } | { problems: string[] }

/** Whether a task's lists are a translation's. */
export const isTranslationAllowed = (allowed: unknown): allowed is TranslationAllowed =>
  typeof allowed === "object" &&
  allowed !== null &&
  (allowed as { kind?: unknown }).kind === "translation"

/** The language names the instruction uses, by storefront language code. */
const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  en: "English (İngilizce)",
  de: "Deutsch (Almanca)",
  fr: "Français (Fransızca)",
  ar: "العربية (Arapça)",
  ru: "Русский (Rusça)",
}

export const languageNameOf = (locale: string): string => LANGUAGE_NAMES[locale] ?? locale

export const segmentCode = (index: number): string => `t${String(index + 1)}`

/** Why a record's texts cannot be sent as they are; nothing is called for it. */
export type UnsendableReason =
  | "translation.ai_nothing"
  | "translation.ai_source_too_long"
  | "translation.ai_source_personal_data"

export type TranslationPrompt =
  { prompt: PromptMessages; allowed: TranslationAllowed } | { refused: UnsendableReason }

/**
 * The call's two messages for these source texts, in order, or why they
 * cannot leave: none, too many or too long (a clipped text would be
 * translated clipped), or holding what reads as personal data (it would be
 * masked, and the mask written back). Never clipped or masked silently.
 */
export function translationPrompt(
  system: string,
  locale: string,
  texts: readonly string[]
): TranslationPrompt {
  const sources = texts.map((text) => text.trim())
  if (sources.length === 0 || sources.every((text) => text === "")) {
    return { refused: "translation.ai_nothing" }
  }
  const total = sources.reduce((sum, text) => sum + Array.from(text).length, 0)
  if (
    sources.length > TRANSLATION_MAX_SEGMENTS ||
    total > TRANSLATION_SOURCE_MAX_CHARS ||
    sources.some((text) => Array.from(text).length > TRANSLATION_SEGMENT_MAX_LENGTH)
  ) {
    return { refused: "translation.ai_source_too_long" }
  }
  if (sources.some(hasPersonalData)) {
    return { refused: "translation.ai_source_personal_data" }
  }
  const segments = Object.fromEntries(sources.map((text, index) => [segmentCode(index), text]))
  const prompt = buildPrompt({
    instruction: system,
    fields: {
      [TRANSLATION_TARGET_FIELD]: languageNameOf(locale),
      [TRANSLATION_SEGMENTS_FIELD]: Object.entries(segments).map(([label, value]) => ({
        label,
        value,
      })),
    },
    maxLengths: { [TRANSLATION_SEGMENTS_FIELD]: TRANSLATION_SEGMENT_MAX_LENGTH },
    maxItems: { [TRANSLATION_SEGMENTS_FIELD]: TRANSLATION_MAX_SEGMENTS },
  })
  // The block as sent must hold every segment whole: the data block's ceiling never cuts one
  const sent = (JSON.parse(prompt.data) as { data: Record<string, unknown> }).data[
    TRANSLATION_SEGMENTS_FIELD
  ] as { label: string; value: string }[] | undefined
  const whole =
    sent?.length === sources.length && sent.every((each) => segments[each.label] === each.value)
  if (!whole) {
    return { refused: "translation.ai_source_too_long" }
  }
  return { prompt, allowed: { kind: "translation", segments } }
}

// What is read of an answer at all: every segment at its longest, with the JSON around it
const MAX_ANSWER_CHARS = TRANSLATION_SOURCE_MAX_CHARS * 4 + 20_000
// A segment far longer than its source is not its translation
const LENGTH_FACTOR = 3
const LENGTH_SLACK = 40
// Markup: a tag's start, a comment, a declaration
const MARKUP = /<\/?[a-z!?]/i
// Markdown that would turn into a link or an image in some reader
const MD_LINK = /\]\(|!\[/
// The prompt's mask for personal data (`redactPersonalData`), echoed back
const MASK = /\[\s*(?:…|\.{3})\s*\]/
// A source's own markup and links, each kept whole: a tag with its attributes, a markdown
// target (its text is translated), an image's mark, an address, a mail, a bare domain
const TAG_TOKENS = /<\/?[a-z!?][^<>]*>?/gi
const MD_TOKENS = /\]\([^)\s]*\)?|!\[/g
const LINK_TOKENS =
  /(?:https?:\/\/|www\.)[^\s<>"'()\]]+|[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[a-z]{2,}|\b[\p{L}\d-]{2,}(?:\.[\p{L}\d-]+)*\.[a-z]{2,}\b/giu

/** The tokens `pattern` finds, trailing punctuation off, in order: compared as a multiset. */
function tokensOf(text: string, pattern: RegExp): string {
  return Array.from(text.matchAll(pattern), ([token]) => token.replace(/[.,;:!?]+$/, ""))
    .sort()
    .join("\n")
}

/**
 * Markup or links the source has must come back exactly as they were:
 * the same tags with the same attributes, the same targets, the same
 * addresses (a model must not swap a domain while it translates).
 */
const changedMarkup = (source: string, text: string): boolean =>
  (MARKUP.test(source) || MD_LINK.test(source)) &&
  (tokensOf(source, TAG_TOKENS) !== tokensOf(text, TAG_TOKENS) ||
    tokensOf(source, MD_TOKENS) !== tokensOf(text, MD_TOKENS))
const changedLinks = (source: string, text: string): boolean =>
  readsAsLink(source) && tokensOf(source, LINK_TOKENS) !== tokensOf(text, LINK_TOKENS)
const UNBROKEN = new RegExp(`\\S{${String(MAX_UNBROKEN_RUN + 1)}}`)

const answerSchema = z
  .object({ segments: z.record(z.string().max(16), z.string().max(MAX_ANSWER_CHARS)) })
  .strict()

function objectOf(raw: string): unknown {
  const text = raw.slice(0, MAX_ANSWER_CHARS)
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start < 0 || end <= start) {
    return null
  }
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown
  } catch {
    return null
  }
}

/** What is wrong with one translated segment against its source; none passes. */
export function segmentProblems(source: string, translated: string): string[] {
  const text = translated.trim()
  if (text === "") {
    return ["empty"]
  }
  const problems: string[] = []
  const length = Array.from(text).length
  if (
    length > TRANSLATION_SEGMENT_MAX_LENGTH * 2 ||
    length > Array.from(source).length * LENGTH_FACTOR + LENGTH_SLACK
  ) {
    return ["length"]
  }
  if (!isCleanText(text, true)) {
    problems.push("control")
  }
  if (
    (MARKUP.test(text) && !MARKUP.test(source)) ||
    (MD_LINK.test(text) && !MD_LINK.test(source)) ||
    changedMarkup(source, text)
  ) {
    problems.push("markup")
  }
  if (UNBROKEN.test(text) && !UNBROKEN.test(source)) {
    return [...problems, "noise"]
  }
  if ((readsAsLink(text) && !readsAsLink(source)) || changedLinks(source, text)) {
    problems.push("link")
  }
  if (hasPersonalData(text) && !hasPersonalData(source)) {
    problems.push("personal_data")
  }
  if (MASK.test(text) && !MASK.test(source)) {
    problems.push("masked_name")
  }
  if (hasSymbolRun(text) && !hasSymbolRun(source)) {
    problems.push("noise")
  }
  return problems
}

/**
 * The answer read against the segments sent: every code once, each
 * translation through `segmentProblems`; any problem refuses it all
 * (`<code>.<problem>`), so a page is never half translated.
 */
export function translationOf(raw: string, allowed: TranslationAllowed): TranslationResult {
  const shaped = answerSchema.safeParse(objectOf(raw))
  if (!shaped.success) {
    return { problems: ["format"] }
  }
  const answered = shaped.data.segments
  if (Object.keys(allowed.segments).length === 0) {
    // Nothing was sent: no answer can be a translation of it
    return { problems: ["format"] }
  }
  const problems: string[] = []
  for (const code of Object.keys(answered)) {
    if (!Object.hasOwn(allowed.segments, code)) {
      problems.push(`${code}.unknown`)
    }
  }
  const segments: Record<string, string> = {}
  for (const [code, source] of Object.entries(allowed.segments)) {
    const translated = Object.hasOwn(answered, code) ? answered[code] : undefined
    if (translated === undefined) {
      problems.push(`${code}.missing`)
      continue
    }
    const found = segmentProblems(source, translated)
    if (found.length > 0) {
      problems.push(...found.map((problem) => `${code}.${problem}`))
      continue
    }
    segments[code] = translated.trim()
  }
  return problems.length > 0 ? { problems: problems.slice(0, 20) } : { segments }
}
