import type { ITranslationModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import { batchTranslationsWorkflow } from "@medusajs/medusa/core-flows"
import { ValidationError } from "../../../lib/errors"
import { translationLocaleOf } from "../../../lib/translations"
import type { TranslationModel } from "../../../lib/translations"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import { CONTENT_DRAFTS_MODULE } from "../../../modules/content-drafts"
import type ContentDraftsModuleService from "../../../modules/content-drafts/service"
import { activePathsIn } from "../../seo/locale-slugs/plan"
import { REGISTRY_TYPES } from "../../seo/locale-slugs/records"
import { setLocaleSlugWorkflow } from "../../seo/locale-slugs/workflows"
import type { SeoEntityType } from "../../seo/entities"
import { pageSeoRows } from "../../seo/steps/seo-meta-rows"
import { upsertSeoMetaWorkflow } from "../../seo/upsert-seo-meta"
import { saveTranslationWorkflow } from "../save-translation"
import { languageRowOf, sourceRowOf } from "../target"
import { translationTargetOf } from "../targets"
import { changedSince, openProposal, slugSetAt } from "./approve-reads"
import { present } from "./steps"
import { TRANSLATION_UNITS, isAiTranslationEntity, modelSourceIdOf } from "./units"

/**
 * A person approves a record's translation (docs/24 C7, K14; adr/0089
 * §4): what waits for review in the language becomes published. The
 * language row and the SEO row move `pending_review` → `approved` (as a
 * person: `assertTransition`), the proposal's core texts are written to
 * Medusa Translation and its slug to the URL registry (C3: a 301 within
 * the language when it replaces one). One record per run; a bulk approval
 * names each record (no "approve all"). The approval is written to the
 * audit log. Every write undoes itself if a later one fails.
 */

export interface ApproveTranslationInput {
  entity_type: string
  entity_id: string
  locale: string
  user_id: string
}

interface ApprovalPlan {
  entity_type: string
  entity_id: string
  locale: string
  model: { model: TranslationModel; source_id: string } | null
  seo: boolean
  seo_entity: SeoEntityType
  core: {
    create: {
      reference_id: string
      reference: string
      locale_code: string
      translations: Record<string, string>
    }[]
    update: { id: string; translations: Record<string, unknown> }[]
  } | null
  slug: { entity_type: string; entity_id: string; locale: string; slug: string } | null
  proposal_id: string | null
}

/** What waits for review in the language; nothing waiting refuses. Read only. */
export const planApprovalStep = createStep(
  "translations-ai-plan-approval",
  async (input: ApproveTranslationInput, { container }) => {
    if (!isAiTranslationEntity(input.entity_type)) {
      throw new ValidationError("translation.ai_entity_unsupported", { field: "entity_type" })
    }
    const locale = translationLocaleOf(input.locale)
    const unit = TRANSLATION_UNITS[input.entity_type]
    const seo = await pageSeoRows(container, unit.seo, input.entity_id, locale)

    let model: ApprovalPlan["model"] = null
    if (unit.model) {
      const target = translationTargetOf(unit.model)
      const sourceId = await modelSourceIdOf(container, input.entity_type, input.entity_id)
      const source = sourceId ? await sourceRowOf(container, target, sourceId) : null
      const row = source ? await languageRowOf(container, target, source.id, locale) : null
      if (source && row?.["translation_status"] === "pending_review") {
        model = { model: unit.model, source_id: source.id }
      }
    }

    const open = await openProposal(container, input.entity_type, input.entity_id, locale)
    let core: ApprovalPlan["core"] = null
    if (unit.core && open && Object.keys(open.proposal.core).length > 0) {
      const [existing] = await container
        .resolve<ITranslationModuleService>(Modules.TRANSLATION)
        .listTranslations(
          { reference_id: input.entity_id, reference: unit.core.reference, locale_code: locale },
          { take: 1 }
        )
      // The core texts were written by someone after the suggestion: it is stale, never applied
      if (existing && changedSince(open.made, existing.updated_at)) {
        throw new ValidationError("translation.approve_stale", { field: "entity_id" })
      }
      core = existing
        ? {
            create: [],
            update: [
              {
                id: existing.id,
                translations: { ...existing.translations, ...open.proposal.core },
              },
            ],
          }
        : {
            create: [
              {
                reference_id: input.entity_id,
                reference: unit.core.reference,
                locale_code: locale,
                translations: open.proposal.core,
              },
            ],
            update: [],
          }
    }
    let slug: ApprovalPlan["slug"] = null
    if (open?.proposal.slug) {
      const type = REGISTRY_TYPES[unit.seo]
      const paths = await activePathsIn(container, locale, type, [input.entity_id])
      // A slug the record already has in the language is replaced only when asked over it
      if (
        paths.has(input.entity_id) &&
        open.proposal.overwrite &&
        changedSince(open.made, await slugSetAt(container, locale, type, input.entity_id))
      ) {
        // Its address was set by someone after the suggestion: the suggested one is stale
        throw new ValidationError("translation.approve_stale", { field: "entity_id" })
      }
      if (!paths.has(input.entity_id) || open.proposal.overwrite) {
        slug = { entity_type: type, entity_id: input.entity_id, locale, slug: open.proposal.slug }
      }
    }
    const plan: ApprovalPlan = {
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      locale,
      model,
      seo: seo.row?.translation_status === "pending_review",
      seo_entity: unit.seo,
      core,
      slug,
      proposal_id: open?.id ?? null,
    }
    if (!plan.model && !plan.seo && !plan.proposal_id) {
      throw new ValidationError("translation.approve_nothing", { field: "entity_id" })
    }
    return new StepResponse(plan)
  }
)

/** Closes the proposal as approved and writes the approval to the audit log; reopened if undone. */
export const closeProposalStep = createStep(
  "translations-ai-close-proposal",
  async (input: { plan: ApprovalPlan; user_id: string }, { container }) => {
    const { plan } = input
    if (plan.proposal_id) {
      await container
        .resolve<ContentDraftsModuleService>(CONTENT_DRAFTS_MODULE)
        .updateContentDrafts({
          id: plan.proposal_id,
          status: "approved",
          decided_by: input.user_id,
          decided_at: new Date(),
        })
    }
    await container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
      kind: "mutation",
      action: "translation.approved",
      actor_type: "user",
      actor_id: input.user_id,
      resource_type: plan.entity_type,
      resource_id: plan.entity_id,
      changes: {
        locale: plan.locale,
        model: plan.model !== null,
        seo: plan.seo,
        core: plan.core !== null,
        slug: plan.slug?.slug ?? null,
      },
    })
    return new StepResponse(true, plan.proposal_id)
  },
  async (id, { container }) => {
    if (id) {
      await container
        .resolve<ContentDraftsModuleService>(CONTENT_DRAFTS_MODULE)
        .updateContentDrafts({ id, status: "draft", decided_by: null, decided_at: null })
    }
  }
)

export const approveTranslationWorkflow = createWorkflow(
  "translations-ai-approve",
  (input: ApproveTranslationInput) => {
    const plan = planApprovalStep(input)
    // The slug first: an address another record holds refuses before anything is published
    when("translations-ai-approve-slug", { plan }, ({ plan }) => plan.slug !== null).then(() => {
      setLocaleSlugWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => present(plan.slug, "slug")),
      })
    })
    when("translations-ai-approve-model", { plan }, ({ plan }) => plan.model !== null).then(() => {
      saveTranslationWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({
          model: present(plan.model, "model").model,
          source_id: present(plan.model, "model").source_id,
          locale: plan.locale,
          values: {},
          translation_status: "approved" as const,
          // Only a person approves (adr/0089 §4): the route asks for a signed-in user
          actor: "human" as const,
        })),
      })
    })
    when("translations-ai-approve-seo", { plan }, ({ plan }) => plan.seo).then(() => {
      upsertSeoMetaWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({
          entity_type: plan.seo_entity,
          entity_id: plan.entity_id,
          locale: plan.locale,
          values: {},
          translation_status: "approved" as const,
          actor: "human" as const,
        })),
      })
    })
    when("translations-ai-approve-core", { plan }, ({ plan }) => plan.core !== null).then(() => {
      batchTranslationsWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({
          create: present(plan.core, "core").create,
          update: present(plan.core, "core").update,
          delete: [],
        })),
      })
    })
    closeProposalStep(
      transform({ plan, input }, ({ plan, input }) => ({ plan, user_id: input.user_id }))
    )
    return new WorkflowResponse(
      transform({ plan }, ({ plan }) => ({
        entity_type: plan.entity_type,
        entity_id: plan.entity_id,
        locale: plan.locale,
        approved: {
          model: plan.model !== null,
          seo: plan.seo,
          core: plan.core !== null,
          slug: plan.slug?.slug ?? null,
        },
      }))
    )
  }
)
