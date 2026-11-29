import { z } from "@medusajs/framework/zod"
import { TRANSLATION_MAX_BATCH } from "../../lib/ai/registry/tasks"
import { AI_TRANSLATION_ENTITIES } from "../../workflows/translations/ai/units"

const NAME = /^[a-z][a-z0-9_]{0,39}$/
const ID = /^[A-Za-z0-9_]{1,64}$/
const FIELD = /^[a-z][a-z0-9_]{0,63}$/
const LOCALE = /^[a-z]{2,3}$/

/**
 * "Yapay zekâyla çevir" (docs/24 C7): the records by id (one is answered
 * at once, several queue a job), the language, optionally the fields and
 * whether an approved translation may be drafted over (it then waits for
 * approval again). The texts are never sent: the server reads them.
 */
export const AdminPostAiTranslation = z
  .object({
    entity_type: z.enum(AI_TRANSLATION_ENTITIES),
    ids: z.array(z.string().regex(ID)).min(1).max(TRANSLATION_MAX_BATCH),
    locale: z.string().regex(LOCALE),
    fields: z.array(z.string().regex(FIELD)).max(40).optional(),
    overwrite: z.boolean().optional(),
    service: z.string().regex(NAME).optional(),
  })
  .strict()
export type AdminPostAiTranslationType = z.infer<typeof AdminPostAiTranslation>

/**
 * A person's approval (K14): each record named, never "all"; the same
 * record twice is refused rather than approved twice.
 */
export const AdminPostTranslationApprove = z
  .object({
    locale: z.string().regex(LOCALE),
    records: z
      .array(
        z
          .object({ entity_type: z.enum(AI_TRANSLATION_ENTITIES), entity_id: z.string().regex(ID) })
          .strict()
      )
      .min(1)
      .max(TRANSLATION_MAX_BATCH)
      .refine(
        (records) =>
          new Set(records.map((each) => `${each.entity_type}:${each.entity_id}`)).size ===
          records.length,
        { message: "translation.approve_repeated" }
      ),
  })
  .strict()
export type AdminPostTranslationApproveType = z.infer<typeof AdminPostTranslationApprove>
