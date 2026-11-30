import { z } from "@medusajs/framework/zod"
import { countWords } from "../content/stats"
import { readsCommercial } from "../email-design/transactional-checks"
import { passing } from "./campaign-text"
import type { CampaignAllowed } from "./campaign-text"
import { jsonObjectOf } from "./product-card"
import {
  MESSAGE_BODY_WORDS,
  MESSAGE_HEADING_COUNT,
  MESSAGE_HEADING_MAX_LENGTH,
  MESSAGE_PARAGRAPHS,
  MESSAGE_PARAGRAPH_MAX_LENGTH,
  TRANSACTIONAL_EMAIL_TEXT_TASK,
} from "./registry/message-tasks"
import type { AiTask } from "./registry/tasks"

/**
 * An order e-mail's block words as the service answers them (docs/27
 * M3c): `{"headings": […], "paragraphs": […]}`, one JSON object, never
 * trusted. Each text as a bulk e-mail's (lib/ai/campaign-text.ts): plain,
 * one line, through the shared gate (markup, a link, a person's data,
 * shouting), no `{token}` and no figure the data block does not hold. And
 * one rule of its own: a transactional e-mail carries no advert (6563,
 * İYS; adr/0038), so a text with a sale's words (`readsCommercial`, the
 * save's own warning list) is refused (`commercial`). A heading that fails
 * drops, one at least must pass; the paragraphs are whole or refused.
 */

export interface MessageWords {
  headings: string[]
  paragraphs: string[]
}

export type MessageWordsResult = { words: MessageWords } | { problems: string[] }

const asTask = (maxLength: number): AiTask => ({
  ...TRANSACTIONAL_EMAIL_TEXT_TASK,
  gate: "plain_text",
  maxLength,
})
const HEADING_TASK = asTask(MESSAGE_HEADING_MAX_LENGTH)
const PARAGRAPH_TASK = asTask(MESSAGE_PARAGRAPH_MAX_LENGTH)

const commercial = (text: string): string[] => (readsCommercial(text) ? ["commercial"] : [])

// More texts than an answer should hold are not read at all
const schema = z
  .object({
    headings: z.array(z.unknown()).max(MESSAGE_HEADING_COUNT * 2),
    paragraphs: z.array(z.unknown()).max(MESSAGE_PARAGRAPHS.max * 2),
  })
  .strict()

/** The answer as headings and paragraphs, or why it was refused. */
export function messageWordsOf(raw: string, allowed: CampaignAllowed): MessageWordsResult {
  const parsed = schema.safeParse(jsonObjectOf(raw))
  if (!parsed.success) {
    return { problems: ["format"] }
  }
  const { headings, paragraphs } = parsed.data
  const taken = passing(headings, HEADING_TASK, allowed, MESSAGE_HEADING_COUNT, commercial)
  if (taken.texts.length === 0) {
    const problems = taken.problems.length > 0 ? taken.problems : ["empty"]
    return { problems: problems.map((each) => `heading.${each}`) }
  }
  const body = passing(paragraphs, PARAGRAPH_TASK, allowed, MESSAGE_PARAGRAPHS.max, commercial)
  if (body.problems.length > 0) {
    return { problems: body.problems.map((each) => `body.${each}`) }
  }
  if (body.texts.length < MESSAGE_PARAGRAPHS.min) {
    return { problems: ["body.empty"] }
  }
  const words = countWords(body.texts.join(" "))
  if (words < MESSAGE_BODY_WORDS.min || words > MESSAGE_BODY_WORDS.max) {
    return { problems: ["body.words"] }
  }
  return { words: { headings: taken.texts, paragraphs: body.texts } }
}
