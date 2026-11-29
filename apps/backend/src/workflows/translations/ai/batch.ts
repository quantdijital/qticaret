import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { quotaLeft } from "../../../lib/ai/bulk-seo"
import { TRANSLATION_MAX_BATCH, TRANSLATION_TASK } from "../../../lib/ai/registry/tasks"
import type { AiFunding } from "../../../lib/ai/registry/services"
import { ValidationError } from "../../../lib/errors"
import { translationLocaleOf } from "../../../lib/translations"
import { enqueueAsyncJobWorkflow } from "../../async-job/enqueue-async-job"
import { readQuota } from "../../ai/bulk-seo/read"
import { runBulkSuggestions } from "../../ai/bulk-run"
import type { BulkSummary } from "../../ai/bulk-run"
import { authorizeTaskStep } from "../../ai/steps/authorize-task"
import { selectServiceStep } from "../../ai/steps/select-service"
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

/**
 * Before anything is queued: the locale is a translation target and the
 * quota left covers one ask per record (on the platform's credits the
 * day's ceiling alone, as each ask claims); else a plain error, no job.
 */
const checkTranslationBatchStep = createStep(
  "translations-ai-check-batch",
  async (input: { locale: string; ids: string[]; funding: AiFunding }, { container }) => {
    translationLocaleOf(input.locale)
    const quota = await readQuota(container)
    const left = quotaLeft(
      input.funding === "platform_credit"
        ? { ...quota, monthly: { ...quota.monthly, limit: null } }
        : quota
    )
    const needed = new Set(input.ids).size
    if (needed > left) {
      throw new ValidationError("ai.seo_fill_quota_short", {
        values: { needed: String(needed), left: String(left) },
      })
    }
    return new StepResponse(needed)
  }
)

export type RequestTranslationBatchInput = Omit<AiTranslationInput, "funding"> & {
  user_id: string
}

/** Authorised, a service chosen, the quota checked, then the `ai.translation` job queued. */
export const requestTranslationBatchWorkflow = createWorkflow(
  "translations-ai-request-batch",
  (input: RequestTranslationBatchInput) => {
    authorizeTaskStep(
      transform({ input }, ({ input }) => ({
        task: TRANSLATION_TASK.id,
        option: null,
        user_id: input.user_id,
      }))
    )
    const chosen = selectServiceStep(
      transform({ input }, ({ input }) => ({
        task: TRANSLATION_TASK.id,
        user_id: input.user_id,
        service: input.service,
      }))
    )
    const records = checkTranslationBatchStep(
      transform({ input, chosen }, ({ input, chosen }) => ({
        locale: input.locale,
        ids: input.ids,
        funding: chosen.funding,
      }))
    )
    const job = enqueueAsyncJobWorkflow.runAsStep({
      input: transform({ input, chosen }, ({ input, chosen }) => ({
        type: "ai.translation",
        input: {
          entity_type: input.entity_type,
          ids: input.ids,
          locale: input.locale,
          ...(input.fields ? { fields: input.fields } : {}),
          ...(input.overwrite === undefined ? {} : { overwrite: input.overwrite }),
          service: chosen.service,
          funding: chosen.funding,
        },
        requested_by: input.user_id,
      })),
    })
    return new WorkflowResponse(
      transform({ job, chosen, records }, ({ job, chosen, records }) => ({
        job_id: job.id,
        service: chosen.service,
        records,
      }))
    )
  }
)
