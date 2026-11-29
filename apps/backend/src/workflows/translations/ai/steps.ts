import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { systemOf } from "../../../lib/ai/instructions"
import { TRANSLATION_TASK } from "../../../lib/ai/registry/tasks"
import { translationPrompt } from "../../../lib/ai/translation"
import type { TranslationAllowed } from "../../../lib/ai/translation"
import { ValidationError } from "../../../lib/errors"
import { CONTENT_DRAFTS_MODULE } from "../../../modules/content-drafts"
import type ContentDraftsModuleService from "../../../modules/content-drafts/service"
import type { CallOutcome } from "../../ai/steps/call-service"
import { AI_SUGGESTION_SOURCE } from "../../ai/steps/save-suggestion"
import type { UpsertSeoMetaInput } from "../../seo/steps/plan-seo-meta"
import type { WriteTranslationInput } from "../steps/write-translation"
import { TRANSLATION_UNITS } from "./units"
import { translationDraftOf } from "./draft"
import type { TranslationDraft } from "./draft"
import { readTranslationPlan } from "./plan"
import type { TranslationPlan, TranslationPlanInput } from "./plan"

/** The `content_draft` kind an AI translation's proposal is kept under (its core texts, its slug). */
export const TRANSLATION_PROPOSAL_KIND = TRANSLATION_TASK.id

export interface PlannedTranslation {
  plan: TranslationPlan
  system: string
  data: string
  allowed: TranslationAllowed
}

/**
 * Reads the record and builds the call (docs/24 C7) before anything is
 * claimed: nothing to translate, too much or text that would leave
 * masked refuses here, so no credit is spent on it. Read only.
 */
export const planTranslationStep = createStep(
  "translations-ai-plan",
  async (input: TranslationPlanInput, { container }) => {
    const plan = await readTranslationPlan(container, input)
    const system = systemOf(TRANSLATION_TASK) ?? ""
    const built = translationPrompt(system, plan.locale, plan.texts)
    if ("refused" in built) {
      throw new ValidationError(built.refused, { field: "entity_id" })
    }
    return new StepResponse<PlannedTranslation>({
      plan,
      system: built.prompt.system,
      data: built.prompt.data,
      allowed: built.allowed,
    })
  }
)

export interface DraftOutcome {
  status: "pending_review" | "refused" | "failed"
  draft: TranslationDraft | null
  problems: string[]
  /** The language row's write as the AI, when there is one. */
  model: WriteTranslationInput | null
  /** The SEO row's write as the AI, when there is one. */
  seo: (UpsertSeoMetaInput & { locale: string; actor: "ai" }) | null
}

/** A value a `when` branch runs only with: its absence there is a programming error. */
export function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new Error(`${what} missing in its branch`)
  }
  return value
}

const NOTHING = { draft: null, model: null, seo: null }

/**
 * The gated answer as the values written: put back together and held to
 * the person's schemas (`translationDraftOf`), each write named as the
 * AI's (`actor: "ai"`: `pending_review`, never approved; K14). A call that
 * did not succeed, or values the schemas refuse, write nothing. Read only.
 */
export const draftTranslationStep = createStep(
  "translations-ai-draft",
  (input: { plan: TranslationPlan; outcome: CallOutcome }) => {
    const { outcome, plan } = input
    if (outcome.status !== "succeeded" || outcome.text === null) {
      return new StepResponse<DraftOutcome>({
        status: outcome.status === "refused" ? "refused" : "failed",
        problems: outcome.problems,
        ...NOTHING,
      })
    }
    const segments = JSON.parse(outcome.text) as Record<string, string>
    const result = translationDraftOf(plan, segments)
    if ("problems" in result) {
      return new StepResponse<DraftOutcome>({
        status: "refused",
        problems: result.problems,
        ...NOTHING,
      })
    }
    const { draft } = result
    return new StepResponse<DraftOutcome>({
      status: "pending_review",
      draft,
      problems: [],
      model:
        plan.model && Object.keys(draft.model).length > 0
          ? {
              model: plan.model.model,
              source_id: plan.model.source_id,
              locale: plan.locale,
              values: draft.model,
              actor: "ai",
            }
          : null,
      seo:
        Object.keys(draft.seo).length > 0
          ? {
              entity_type: TRANSLATION_UNITS[plan.entity_type].seo,
              entity_id: plan.entity_id,
              locale: plan.locale,
              values: draft.seo,
              actor: "ai",
            }
          : null,
    })
  }
)

/** What a proposal keeps beside the language rows: what has no review state of its own. */
export interface TranslationProposal {
  locale: string
  /** Core texts (Medusa Translation has no review state: written on approval only). */
  core: Record<string, string>
  /** The slug suggested; set in the URL registry on approval only. */
  slug: string | null
  /** Asked over approved texts: the approval may replace the record's slug too. */
  overwrite: boolean
}

export const proposalText = (proposal: TranslationProposal): string => JSON.stringify(proposal)

export function proposalOf(text: string): TranslationProposal | null {
  try {
    const value = JSON.parse(text) as Partial<TranslationProposal>
    const core: unknown = value.core
    return typeof value.locale === "string" && typeof core === "object" && core !== null
      ? {
          locale: value.locale,
          core: core as Record<string, string>,
          slug: typeof value.slug === "string" ? value.slug : null,
          overwrite: value.overwrite === true,
        }
      : null
  } catch {
    return null
  }
}

/**
 * Keeps the translation's proposal as an AI suggestion (`content_draft`,
 * adr/0071 §5): its core texts and slug, which wait for a person, and the
 * prompt as it left. Earlier open proposals of the record in the language
 * are closed (rejected): one proposal waits at a time. Undone by deleting
 * it and opening the closed ones again.
 */
export const saveProposalStep = createStep(
  "translations-ai-save-proposal",
  async (
    input: {
      plan: TranslationPlan
      draft: TranslationDraft
      service: string
      system: string
      data: string
      user_id: string
    },
    { container }
  ) => {
    const drafts = container.resolve<ContentDraftsModuleService>(CONTENT_DRAFTS_MODULE)
    const { plan } = input
    const open = await drafts.listContentDrafts(
      {
        entity_type: plan.entity_type,
        entity_id: plan.entity_id,
        kind: TRANSLATION_PROPOSAL_KIND,
        status: "draft",
      },
      { take: null }
    )
    const closed = open
      .filter((each) => proposalOf(each.text)?.locale === plan.locale)
      .map((each) => each.id)
    if (closed.length > 0) {
      await drafts.updateContentDrafts(
        closed.map((id) => ({ id, status: "rejected" as const, decided_at: new Date() }))
      )
    }
    const created = await drafts.createContentDrafts({
      entity_type: plan.entity_type,
      entity_id: plan.entity_id,
      kind: TRANSLATION_PROPOSAL_KIND,
      text: proposalText({
        locale: plan.locale,
        core: input.draft.core,
        slug: input.draft.slug,
        overwrite: plan.overwrite,
      }),
      prompt: `${input.system}\n\n${input.data}`,
      provider: input.service,
      source: AI_SUGGESTION_SOURCE,
      status: "draft",
      problems: null,
      created_by: input.user_id,
    })
    return new StepResponse({ id: created.id }, { id: created.id, reopened: closed })
  },
  async (undo, { container }) => {
    if (!undo) {
      return
    }
    const drafts = container.resolve<ContentDraftsModuleService>(CONTENT_DRAFTS_MODULE)
    await drafts.deleteContentDrafts(undo.id)
    if (undo.reopened.length > 0) {
      await drafts.updateContentDrafts(
        undo.reopened.map((id) => ({ id, status: "draft" as const, decided_at: null }))
      )
    }
  }
)
