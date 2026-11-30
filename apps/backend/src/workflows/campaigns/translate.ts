import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { systemOf } from "../../lib/ai/instructions"
import { TRANSLATION_TASK } from "../../lib/ai/registry/tasks"
import { translationPrompt } from "../../lib/ai/translation"
import type { TranslationAllowed } from "../../lib/ai/translation"
import { segmentCode } from "../../lib/ai/translation"
import { campaignTexts, withCampaignTexts } from "../../lib/campaigns/translate-texts"
import type { CampaignTexts } from "../../lib/campaigns/translate-texts"
import { ValidationError } from "../../lib/errors"
import { CAMPAIGNS_MODULE } from "../../modules/campaigns"
import { authorizeTaskStep } from "../ai/steps/authorize-task"
import type { CallOutcome } from "../ai/steps/call-service"
import { callServiceStep } from "../ai/steps/call-service"
import { claimQuotaStep, releaseUntakenStep } from "../ai/steps/claim-quota"
import { failOnCallErrorStep, recordUsageStep } from "../ai/steps/record-usage"
import { selectServiceStep } from "../ai/steps/select-service"
import { campaignOf } from "./save"

export interface TranslateCampaignInput extends CampaignTexts {
  id: string
  locale: string
  user_id: string
}

/** The answer: the e-mail in the language, for the editor to show; nothing is stored. */
export interface CampaignTranslationDraft {
  status: "drafted" | "refused" | "failed"
  translation: CampaignTexts | null
  problems: string[]
}

interface Planned {
  system: string
  data: string
  allowed: TranslationAllowed
  count: number
}

/** The call built from the Turkish as typed; nothing to translate or too much refuses here, free. */
const planCampaignTranslationStep = createStep(
  "campaigns-ai-translate-plan",
  async (input: TranslateCampaignInput, { container }) => {
    // The campaign must be the shop's and still a draft's to be worth translating
    const campaign = await campaignOf(container.resolve(CAMPAIGNS_MODULE), input.id)
    if (campaign.channel !== "email") {
      throw new ValidationError("campaigns.translation_email_only", { field: "id" })
    }
    const texts = campaignTexts(input)
    const built = translationPrompt(systemOf(TRANSLATION_TASK) ?? "", input.locale, texts)
    if ("refused" in built) {
      throw new ValidationError(built.refused, { field: "body" })
    }
    return new StepResponse<Planned>({
      system: built.prompt.system,
      data: built.prompt.data,
      allowed: built.allowed,
      count: texts.length,
    })
  }
)

/** The gated answer put back into a copy of the Turkish. Read only. */
const draftCampaignTranslationStep = createStep(
  "campaigns-ai-translate-draft",
  (input: { source: CampaignTexts; planned: Planned; outcome: CallOutcome }) => {
    const { outcome } = input
    if (outcome.status !== "succeeded" || outcome.text === null) {
      return new StepResponse<CampaignTranslationDraft>({
        status: outcome.status === "refused" ? "refused" : "failed",
        translation: null,
        problems: outcome.problems,
      })
    }
    const segments = JSON.parse(outcome.text) as Record<string, string>
    const texts = Array.from(
      { length: input.planned.count },
      (_, index) => segments[segmentCode(index)] ?? ""
    )
    return new StepResponse<CampaignTranslationDraft>({
      status: "drafted",
      translation: withCampaignTexts(input.source, texts),
      problems: [],
    })
  }
)

/**
 * "Yapay zekâyla çevir" in the campaign editor (docs/27 M3): the e-mail's
 * Turkish as typed sent as numbered segments through the platform's
 * translation task (its instruction, gate, quota and usage record, as a
 * page's translation), and the answer put back into a copy of the
 * Turkish. Nothing is stored: the editor shows it in the language's tab
 * and a person saves it (K14, adr/0089 §4: the AI never publishes).
 */
export const translateCampaignWorkflow = createWorkflow(
  "campaigns-ai-translate",
  (input: TranslateCampaignInput) => {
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
        service: null,
        funding: undefined,
      }))
    )
    const planned = planCampaignTranslationStep(input)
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
    recordUsageStep(
      transform({ input, chosen, outcome }, ({ input, chosen, outcome }) => ({
        task: TRANSLATION_TASK.id,
        capability: chosen.capability,
        service: chosen.service,
        funding: chosen.funding,
        outcome,
        entity_type: "bulk_message",
        entity_id: input.id,
        suggestion_id: null,
        user_id: input.user_id,
        remember: chosen.remember,
      }))
    )
    const drafted = draftCampaignTranslationStep(
      transform({ input, planned, outcome }, ({ input, planned, outcome }) => ({
        source: { subject: input.subject, preheader: input.preheader, body: input.body },
        planned,
        outcome,
      }))
    )
    failOnCallErrorStep(
      transform({ chosen, outcome }, ({ chosen, outcome }) => ({
        service: chosen.service,
        outcome,
        alternatives: chosen.alternatives,
      }))
    )
    return new WorkflowResponse(drafted)
  }
)
