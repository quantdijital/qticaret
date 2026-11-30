import { AI_CANDIDATE_COUNT, AI_TEMPERATURE } from "./catalog-tasks"
import type { AiTask } from "./tasks"

// --- docs/27 M3c: an order e-mail's own heading and text blocks (transactional, adr/0036) ---

/** Headings asked for in one call: the short texts' candidates (adr/0074 §4). */
export const MESSAGE_HEADING_COUNT = AI_CANDIDATE_COUNT

/** The longest heading offered: a heading block takes 200 (lib/email-design/schema.ts). */
export const MESSAGE_HEADING_MAX_LENGTH = 120

/** A text block's paragraphs: an order e-mail's note, read in a glance. */
export const MESSAGE_PARAGRAPHS = { min: 1, max: 3 } as const

/** The longest paragraph, in characters. */
export const MESSAGE_PARAGRAPH_MAX_LENGTH = 500

/** The paragraphs' words together: shorter than a campaign's, a note beside the order. */
export const MESSAGE_BODY_WORDS = { min: 8, target: 50, max: 150 } as const

/** How much of the block's saved words goes. */
export const MESSAGE_BLOCK_FACT_LENGTH = 1_000

/** The whole answer, in characters: three headings and the paragraphs as JSON. */
export const MESSAGE_TEXT_MAX_LENGTH = 2_400

/** The data block's field naming the language the words are written in (facts/message.ts). */
export const MESSAGE_LANGUAGE_FIELD = "language"

/**
 * An order e-mail's own words (docs/27 M3c): three headings and a short
 * text for a heading or text block of a customer message's block layout
 * (a transactional e-mail, never a campaign). Read on the server alone:
 * which message it is (its subject, the shop's or the platform's, with its
 * `{belirteç}`s unfilled), the block's saved words, the shop's name and
 * the layout's language. Never an order, a customer, a sample value or a
 * recipient. No flag: every shop sends these messages. The owner and the
 * admin write the messages' words (the panel's "Müşteri mesajları"); a
 * support session has no role, so it never asks (authorize-task).
 */
export const TRANSACTIONAL_EMAIL_TEXT_TASK: AiTask = {
  id: "transactional_email_text",
  capability: "text",
  mode: "sync",
  options: [],
  roles: ["owner", "admin"],
  credits: 1,
  gate: "transactional_email_text",
  maxLength: MESSAGE_TEXT_MAX_LENGTH,
  entities: ["message_template"],
  factMaxLengths: { body: MESSAGE_BLOCK_FACT_LENGTH },
  json: true,
  prose: true,
  temperature: AI_TEMPERATURE.long,
}
