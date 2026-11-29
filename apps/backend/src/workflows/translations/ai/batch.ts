import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { TRANSLATION_MAX_BATCH } from "../../../lib/ai/registry/tasks"
import { runBulkSuggestions } from "../../ai/bulk-run"
import type { BulkSummary } from "../../ai/bulk-run"
import { readTranslationPlan } from "./plan"
import { translateRecordWorkflow } from "./translate-record"
import { AI_TRANSLATION_ENTITIES } from "./units"

/**
 * "Yapay zekâyla çevir" for several records (docs/24 C7): the records the
 * panel listed, at most `TRANSLATION_MAX_BATCH`, translated one by one as
 * the `ai.translation` job through the single record's workflow (the same
 * plan, gate, quota, usage row and drafts). Every result waits for a
 * person (K14); nothing is approved here.
 */

const NAME = /^[a-z][a-z0-9_]{0,39}$/
const ID = /^[A-Za-z0-9_]{1,64}$/
const FIELD = /^[a-z][a-z0-9_]{0,63}$/

export const AiTranslationInput = z
  .object({
    entity_type: z.enum(AI_TRANSLATION_ENTITIES),
    ids: z.array(z.string().regex(ID)).min(1).max(TRANSLATION_MAX_BATCH),
    locale: z.string().max(16),
    fields: z.array(z.string().regex(FIELD)).max(40).optional(),
    overwrite: z.boolean().optional(),
    service: z.string().regex(NAME).optional(),
    // Set on the server when queued (never the request's): each record is paid that way or not asked
    funding: z.enum(["own_key", "platform_credit"]).optional(),
  })
  .strict()
export type AiTranslationInput = z.infer<typeof AiTranslationInput>

export type TranslationBatchSummary = BulkSummary & { records: number }

/** The job's loop: each record through the single record's workflow, as who queued it. */
export async function translateBatch(
  container: MedusaContainer,
  input: AiTranslationInput & { user_id: string },
  progress: (percent: number) => Promise<void>
): Promise<TranslationBatchSummary> {
  const ids = [...new Set(input.ids)].slice(0, TRANSLATION_MAX_BATCH)
  const common = {
    entity_type: input.entity_type,
    locale: input.locale,
    fields: input.fields,
    overwrite: input.overwrite,
  }
  const summary = await runBulkSuggestions(
    {
      // Nothing left to translate (approved meanwhile, no text): not asked, no credit spent
      waiting: async (id) => {
        try {
          return (
            (await readTranslationPlan(container, { ...common, entity_id: id })).texts.length === 0
          )
        } catch {
          // Its own run says why (a record deleted meanwhile): counted as failed there
          return false
        }
      },
      suggest: async (id) => {
        const { result } = await translateRecordWorkflow(container).run({
          input: {
            ...common,
            entity_id: id,
            user_id: input.user_id,
            ...(input.service === undefined ? {} : { service: input.service }),
            ...(input.funding === undefined ? {} : { funding: input.funding }),
          },
        })
        return result.status === "pending_review" ? "draft" : "refused"
      },
      progress,
      failedEvent: "ai.translation_record_failed",
    },
    ids,
    0
  )
  return { ...summary, records: ids.length }
}
