import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { quotaLeft } from "../../../lib/ai/bulk-seo"
import { TRANSLATION_TASK } from "../../../lib/ai/registry/tasks"
import type { AiFunding } from "../../../lib/ai/registry/services"
import { ValidationError } from "../../../lib/errors"
import { translationLocaleOf } from "../../../lib/translations"
import { enqueueAsyncJobWorkflow } from "../../async-job/enqueue-async-job"
import { readQuota } from "../../ai/bulk-seo/read"
import { authorizeTaskStep } from "../../ai/steps/authorize-task"
import { selectServiceStep } from "../../ai/steps/select-service"
import type { AiTranslationInput } from "./batch"

/*
 * The request side of the `ai.translation` job, apart from its loop
 * (`./batch`): the job registry loads the loop, and the loop must not load
 * the queue, which loads the registry (an import cycle).
 */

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
