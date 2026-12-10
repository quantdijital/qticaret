import { z } from "@medusajs/framework/zod"
import { defineSection } from "./define"

/**
 * "Mağaza notları" (adr/0093 Ek 2026-12-06), Settings > Yapay zekâ: the
 * notes themselves are rows of the ai-chat module; this section is their
 * two switches. `enabled` ("Notları kullan"): the chat and the side
 * assistant read them, on by default (with no note nothing is added).
 * `in_texts`: AI text tasks (a product's description, its SEO texts)
 * read them too, off by default.
 */
export interface AiNotesSettings {
  enabled: boolean
  in_texts: boolean
}

export const AI_NOTES_DEFAULTS: AiNotesSettings = { enabled: true, in_texts: false }

export const aiNotesSection = defineSection<AiNotesSettings>(
  "ai_notes",
  { enabled: z.boolean(), in_texts: z.boolean() },
  AI_NOTES_DEFAULTS
)
