import { MedusaError } from "@medusajs/framework/utils"
import { AiTranslationInput, translateBatch } from "../../translations/ai/batch"
import type { JobType } from "./types"

/**
 * AI translations of up to 50 records (docs/24 C7): each record's texts
 * written in the language as the AI, waiting for a person's approval
 * (K14); nothing is published. Queued only by `POST /admin/translations/ai`,
 * which checks the role and the quota first. Asked as the staff member who
 * queued it, one record at a time.
 */
export const aiTranslation: JobType<AiTranslationInput> = {
  input: AiTranslationInput,
  singleton: true,
  internal: true,
  managersOnly: true,
  resultTtlDays: 7,
  containsPersonalData: false,
  execute: async ({ container, job, progress }, input) => {
    if (!job.requested_by) {
      // Never queued by the platform: a translation is always some staff member's ask
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "staff.forbidden")
    }
    const summary = await translateBatch(
      container,
      { ...input, user_id: job.requested_by },
      (percent) => progress(percent)
    )
    return { summary: { ...summary } }
  },
}
