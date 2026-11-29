import {
  WorkflowResponse,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import type { AiFunding } from "../../../lib/ai/registry/services"
import { TRANSLATION_TASK } from "../../../lib/ai/registry/tasks"
import { authorizeTaskStep } from "../../ai/steps/authorize-task"
import { callServiceStep } from "../../ai/steps/call-service"
import { claimQuotaStep, releaseUntakenStep } from "../../ai/steps/claim-quota"
import {
  failOnCallErrorStep,
  linkUsageSuggestionStep,
  recordUsageStep,
} from "../../ai/steps/record-usage"
import { selectServiceStep } from "../../ai/steps/select-service"
import { upsertSeoMetaWorkflow } from "../../seo/upsert-seo-meta"
import { saveTranslationWorkflow } from "../save-translation"
import type { TranslationPlanInput } from "./plan"
import { draftTranslationStep, planTranslationStep, present, saveProposalStep } from "./steps"

export interface TranslateRecordInput extends TranslationPlanInput {
  user_id: string
  service?: string | null | undefined
  /** A bulk job's item: the way of paying it was queued with. */
  funding?: AiFunding | undefined
}

/**
 * "Yapay zekâyla çevir" for one record (docs/24 C7, adr/0089 §4): the
 * task authorised and a service chosen as for any AI task, the record
 * read and its texts sent as numbered segments (nothing to translate,
 * too much or masked text refuses before any claim), the call counted,
 * made and gated against its sources, the claim given back when the
 * service never took the job, the attempt recorded (never undone: a
 * paid call stays counted). Then the answer is put back together and
 * held to a person's schemas, and written as the AI: the language row
 * and the SEO row `pending_review` (`statusAfterWrite("ai")`; never
 * approved, K14), the core texts and the slug kept as a proposal for
 * the approval. Each write undoes itself if a later step fails.
 */
export const translateRecordWorkflow = createWorkflow(
  "translations-ai-translate-record",
  (input: TranslateRecordInput) => {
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
        funding: input.funding,
      }))
    )
    const planned = planTranslationStep(
      transform({ input }, ({ input }) => ({
        entity_type: input.entity_type,
        entity_id: input.entity_id,
        locale: input.locale,
        fields: input.fields,
        overwrite: input.overwrite,
      }))
    )
    const claimed = claimQuotaStep(
      transform({ chosen }, ({ chosen }) => ({
        capability: chosen.capability,
        funding: chosen.funding,
      }))
    )
    const outcome = callServiceStep(
      transform({ chosen, planned }, ({ chosen, planned }) => ({
        task: TRANSLATION_TASK.id,
        capability: chosen.capability,
        service: chosen.service,
        system: planned.system,
        data: planned.data,
        allowed: planned.allowed,
        operation: chosen.operation,
      }))
    )
    releaseUntakenStep(
      transform({ claimed, outcome }, ({ claimed, outcome }) => ({ claimed, outcome }))
    )
    const usage = recordUsageStep(
      transform({ input, chosen, outcome }, ({ input, chosen, outcome }) => ({
        task: TRANSLATION_TASK.id,
        capability: chosen.capability,
        service: chosen.service,
        funding: chosen.funding,
        outcome,
        entity_type: input.entity_type,
        entity_id: input.entity_id,
        suggestion_id: null,
        user_id: input.user_id,
        remember: chosen.remember,
      }))
    )
    const drafted = draftTranslationStep(
      transform({ planned, outcome }, ({ planned, outcome }) => ({ plan: planned.plan, outcome }))
    )

    // The AI's text waits for a person (adr/0089 §4): both writes are `actor: "ai"`, `pending_review`
    when("translations-ai-write-model", { drafted }, ({ drafted }) => drafted.model !== null).then(
      () => {
        saveTranslationWorkflow.runAsStep({
          input: transform({ drafted }, ({ drafted }) => present(drafted.model, "model write")),
        })
      }
    )
    when("translations-ai-write-seo", { drafted }, ({ drafted }) => drafted.seo !== null).then(
      () => {
        upsertSeoMetaWorkflow.runAsStep({
          input: transform({ drafted }, ({ drafted }) => present(drafted.seo, "SEO write")),
        })
      }
    )

    const proposal = when("translations-ai-keep-proposal", { drafted }, ({ drafted }) =>
      Boolean(drafted.draft)
    ).then(() =>
      saveProposalStep(
        transform({ input, planned, drafted, chosen }, ({ input, planned, drafted, chosen }) => ({
          plan: planned.plan,
          draft: present(drafted.draft, "draft"),
          service: chosen.service,
          system: planned.system,
          data: planned.data,
          user_id: input.user_id,
        }))
      )
    )

    linkUsageSuggestionStep(
      transform({ usage, proposal }, ({ usage, proposal }) => ({
        usage_id: usage.usage_id,
        usage_ids: usage.usage_ids,
        suggestion_id: proposal?.id ?? null,
      }))
    )
    failOnCallErrorStep(
      transform({ chosen, outcome }, ({ chosen, outcome }) => ({
        service: chosen.service,
        outcome,
        alternatives: chosen.alternatives,
      }))
    )
    return new WorkflowResponse(
      transform(
        { planned, drafted, chosen, proposal },
        ({ planned, drafted, chosen, proposal }) => ({
          entity_type: planned.plan.entity_type,
          entity_id: planned.plan.entity_id,
          locale: planned.plan.locale,
          service: chosen.service,
          status: drafted.status,
          proposal_id: proposal?.id ?? null,
          translated: drafted.draft
            ? {
                model: Object.keys(drafted.draft.model),
                seo: Object.keys(drafted.draft.seo),
                core: Object.keys(drafted.draft.core),
              }
            : null,
          slug: drafted.draft?.slug ?? null,
          skipped: planned.plan.skipped,
          problems: drafted.problems,
        })
      )
    )
  }
)
