import type { AiTask } from "./tasks"

/**
 * "Yapay zekâyla çevir" (docs/24 C7, adr/0089 §4): a record's texts in
 * another storefront language, as one JSON object of numbered segments
 * (lib/ai/translation.ts). The answer is a draft: its rows are written
 * `pending_review` and wait for a person (K14). Not prose in the shop's
 * voice: neither the writing guidance nor an owner's craft applies.
 */

/** Platform credits one record's translation costs (the shared table, adr/0085 K4). */
export const TRANSLATION_CREDITS = 3

/** Most segments (text nodes, alt texts, short fields) one record sends. */
export const TRANSLATION_MAX_SEGMENTS = 400

/** The longest one segment may be, as sent; a longer one refuses the record before the call. */
export const TRANSLATION_SEGMENT_MAX_LENGTH = 4_000

/** All segments' source characters together; more refuses the record before the call. */
export const TRANSLATION_SOURCE_MAX_CHARS = 20_000

/** The answer is about as long as the source; room for a longer language and the JSON. */
export const TRANSLATION_MAX_TOKENS = 12_000

/** Most records one request names (a page's ids picked in the panel; the bulk job's ceiling). */
export const TRANSLATION_MAX_BATCH = 50

/** Low: a translation follows its source, it does not invent. */
const TRANSLATION_TEMPERATURE = 0.2

export const TRANSLATION_TASK: AiTask = {
  id: "translation",
  capability: "text",
  mode: "job",
  options: [],
  // Those who write a page's texts: content and catalog writes are not among operations'
  roles: ["owner", "admin"],
  credits: TRANSLATION_CREDITS,
  gate: "translation",
  // One segment's length; the answer as a whole is held by its segments
  maxLength: TRANSLATION_SEGMENT_MAX_LENGTH,
  maxTokens: TRANSLATION_MAX_TOKENS,
  entities: ["product", "category", "collection", "brand", "page", "post"],
  maxBatch: TRANSLATION_MAX_BATCH,
  json: true,
  temperature: TRANSLATION_TEMPERATURE,
}
