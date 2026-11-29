import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import type { ContentDoc } from "../../lib/content"
import { ConflictError } from "../../lib/errors"
import { assertLegalTokens, translationStarterOf, withoutStarterNote } from "../../lib/legal"
import type { LegalKind } from "../../lib/legal"
import { statusAfterWrite } from "../../lib/translations/status"
import type { TranslationStatus } from "../../lib/translations/status"
import { LEGAL_MODULE } from "../../modules/legal"
import type LegalModuleService from "../../modules/legal/service"
import { refreshStorefrontStep } from "../storefront/steps/refresh-storefront"
import { bodyHashOf } from "./documents"
import { translationOf } from "./translations"

export interface SaveLegalTranslationInput {
  kind: LegalKind
  /** A translation target (`translationLocaleOf`), never the default language. */
  locale: string
  title: string
  body: ContentDoc
  /** A person's save is approved unless they keep it a draft or send it for review (adr/0089 §4). */
  translation_status?: TranslationStatus
  actor_id: string | null
}

/**
 * The values a language row is written with: its state after a person's
 * save, and once approved the text fixed like a published one (its
 * starter's note removed, hashed, dated, signed); unapproved, none of that.
 */
export function translationValues(input: SaveLegalTranslationInput, now = new Date()) {
  const status = statusAfterWrite("human", input.translation_status)
  const approved = status === "approved"
  const body = approved ? withoutStarterNote(input.body) : input.body
  return {
    title: input.title,
    body: body as unknown as Record<string, unknown>,
    translation_status: status,
    body_hash: approved ? bodyHashOf(body) : null,
    published_at: approved ? now : null,
    published_by: approved ? input.actor_id : null,
  }
}

type Values = ReturnType<typeof translationValues>

interface Undo {
  id: string
  /** The row's values before this save; null when the save made it. */
  before: Values | null
}

/**
 * The language row of the Turkish version in force written (docs/24 E1):
 * its tokens checked as the Turkish text's; 409 while nothing Turkish is
 * published. Undone, the row's text before comes back, or it goes.
 */
const saveTranslationStep = createStep(
  "legal-save-translation",
  async (input: SaveLegalTranslationInput, { container }) => {
    assertLegalTokens(input.body, input.kind)
    const service = container.resolve<LegalModuleService>(LEGAL_MODULE)
    const source = await service.versionOf(input.kind, "published")
    if (!source) {
      throw new ConflictError("legal.translation_unpublished")
    }
    const values = translationValues(input)
    const existing = await translationOf(container, source.id, input.locale)
    if (existing) {
      const updated = await service.updateLegalDocuments({ id: existing.id, ...values })
      const before: Values = {
        title: existing.title,
        body: existing.body,
        translation_status: existing.translation_status,
        body_hash: existing.body_hash,
        published_at: existing.published_at ? new Date(existing.published_at) : null,
        published_by: existing.published_by,
      }
      return new StepResponse(updated, { id: existing.id, before } satisfies Undo)
    }
    const created = await service.createLegalDocuments({
      kind: input.kind,
      version: source.version,
      locale: input.locale,
      source_id: source.id,
      created_by: input.actor_id,
      ...values,
    })
    return new StepResponse(created, { id: created.id, before: null } satisfies Undo)
  },
  async (undo: Undo | undefined, { container }) => {
    if (!undo) {
      return
    }
    const service = container.resolve<LegalModuleService>(LEGAL_MODULE)
    if (undo.before) {
      await service.updateLegalDocuments({ id: undo.id, ...undo.before })
    } else {
      await service.deleteLegalDocuments([undo.id])
    }
  }
)

/** A kind's starter in a language, or 404 (`legal.translation_no_starter`). */
export function translationStarterFor(kind: LegalKind, locale: string) {
  const starter = translationStarterOf(kind, locale)
  if (!starter) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "legal.translation_no_starter")
  }
  return starter
}

/**
 * A legal text written in another language (docs/24 E1), one kind at a
 * time with its Turkish text (the same lock); the storefront shows an
 * approved one at once.
 */
export const saveLegalTranslationWorkflow = createWorkflow(
  "legal-save-translation",
  (input: SaveLegalTranslationInput) => {
    const key = transform({ input }, ({ input }) => `legal:${input.kind}`)
    acquireLockStep({ key, timeout: 10, ttl: 30 })
    const saved = saveTranslationStep(input)
    releaseLockStep({ key })
    refreshStorefrontStep(["legal"])
    return new WorkflowResponse(saved)
  }
)
