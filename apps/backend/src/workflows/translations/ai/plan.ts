import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { ITranslationModuleService } from "@medusajs/framework/types"
import { ValidationError } from "../../../lib/errors"
import { docTextSlots } from "../../../lib/translations/doc-text"
import { TRANSLATION_MODELS, translationLocaleOf } from "../../../lib/translations"
import { activePathsIn } from "../../seo/locale-slugs/plan"
import { REGISTRY_TYPES } from "../../seo/locale-slugs/records"
import { pageSeoRows } from "../../seo/steps/seo-meta-rows"
import { languageRowOf, sourceRowOf, specOf } from "../target"
import { translationTargetOf } from "../targets"
import { TRANSLATION_UNITS, isAiTranslationEntity, modelSourceIdOf } from "./units"
import type { AiTranslationEntity } from "./units"

/**
 * What a record's AI translation asks for (docs/24 C7), read before any
 * call: its parts, the source fields with text, and each text as a
 * numbered segment (a document's text nodes and alt texts one by one).
 * A part whose language row is already approved is left alone unless
 * `overwrite` is asked (K14: a person's approved text is never replaced
 * silently, and even then the new text waits for approval); a core field
 * already translated likewise; a slug is suggested only where the record
 * has none in the language. Read only.
 */

export type TranslationPart = "core" | "model" | "seo"

export interface TranslationPlanInput {
  entity_type: string
  entity_id: string
  locale: string
  /** Field names to translate; every translatable field with text when left out. */
  fields?: readonly string[] | null | undefined
  overwrite?: boolean | undefined
}

export interface PlanSegment {
  part: TranslationPart
  field: string
  /** The text's place in a document, by `docTextSlots` order; null for a plain field. */
  slot: number | null
}

export interface TranslationPlan {
  entity_type: AiTranslationEntity
  entity_id: string
  locale: string
  overwrite: boolean
  /** Our model's source row, when its part is asked. */
  model: {
    model: NonNullable<(typeof TRANSLATION_UNITS)[AiTranslationEntity]["model"]>
    source_id: string
  } | null
  /** Source values of the fields asked, by part. */
  sources: Record<TranslationPart, Record<string, unknown>>
  segments: PlanSegment[]
  /** Each segment's source text, in order. */
  texts: string[]
  /** Whether a slug may be suggested in the language (none yet, or `overwrite`). */
  slug: boolean
  /** Parts and fields left alone, and why (`model.approved`, `core.title.translated`). */
  skipped: string[]
}

const isDoc = (value: unknown): boolean =>
  typeof value === "object" && value !== null && (value as { type?: unknown }).type === "doc"

/** Whether a source value has anything to translate. */
const hasText = (value: unknown): boolean =>
  typeof value === "string" ? value.trim() !== "" : isDoc(value) && docTextSlots(value).length > 0

type Row = Record<string, unknown>

async function coreRows(
  container: MedusaContainer,
  entity: string,
  fields: readonly string[],
  id: string,
  reference: string,
  locale: string
): Promise<{ source: Row; existing: Row }> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity,
    fields: ["id", ...fields],
    filters: { id },
  })
  const source = data[0] as Row | undefined
  if (!source) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "seo.entity_unknown")
  }
  const [translation] = await container
    .resolve<ITranslationModuleService>(Modules.TRANSLATION)
    .listTranslations({ reference_id: id, reference, locale_code: locale }, { take: 1 })
  return { source, existing: translation?.translations ?? {} }
}

export async function readTranslationPlan(
  container: MedusaContainer,
  input: TranslationPlanInput
): Promise<TranslationPlan> {
  if (!isAiTranslationEntity(input.entity_type)) {
    throw new ValidationError("translation.ai_entity_unsupported", { field: "entity_type" })
  }
  const locale = translationLocaleOf(input.locale)
  const entity = input.entity_type
  const unit = TRANSLATION_UNITS[entity]
  const overwrite = input.overwrite === true
  const skipped: string[] = []
  const candidates: Record<TranslationPart, Row> = { core: {}, model: {}, seo: {} }
  const offered = new Set<string>()

  // The SEO rows first: reading them also checks the record exists (and a page's kind)
  const seo = await pageSeoRows(container, unit.seo, input.entity_id, locale)
  for (const field of TRANSLATION_MODELS.seo_meta.fields) {
    offered.add(field)
    const value = seo.source?.[field as keyof typeof seo.source]
    if (hasText(value)) {
      candidates.seo[field] = value
    }
  }
  if (seo.row?.translation_status === "approved" && !overwrite) {
    candidates.seo = {}
    skipped.push("seo.approved")
  }

  let model: TranslationPlan["model"] = null
  if (unit.model) {
    const target = translationTargetOf(unit.model)
    const sourceId = await modelSourceIdOf(container, entity, input.entity_id)
    const source = sourceId ? await sourceRowOf(container, target, sourceId) : null
    if (source) {
      const row = await languageRowOf(container, target, source.id, locale)
      for (const field of specOf(target, source).fields) {
        if (unit.derived.includes(field)) {
          continue
        }
        offered.add(field)
        if (hasText(source[field])) {
          candidates.model[field] = source[field]
        }
      }
      if (row?.["translation_status"] === "approved" && !overwrite) {
        candidates.model = {}
        skipped.push("model.approved")
      }
      model = { model: unit.model, source_id: source.id }
    }
  }

  if (unit.core) {
    const { source, existing } = await coreRows(
      container,
      unit.core.entity,
      unit.core.fields,
      input.entity_id,
      unit.core.reference,
      locale
    )
    for (const field of unit.core.fields) {
      offered.add(field)
      if (!hasText(source[field])) {
        continue
      }
      if (hasText(existing[field]) && !overwrite) {
        skipped.push(`core.${field}.translated`)
        continue
      }
      candidates.core[field] = source[field]
    }
  }

  const asked = input.fields?.length ? new Set(input.fields) : null
  for (const field of asked ?? []) {
    if (!offered.has(field)) {
      throw new ValidationError("translation.field_not_translatable", { field })
    }
  }
  const sources: TranslationPlan["sources"] = { core: {}, model: {}, seo: {} }
  const segments: PlanSegment[] = []
  const texts: string[] = []
  // The title first: the segments after it read in its light
  for (const part of ["core", "model", "seo"] as const) {
    for (const [field, value] of Object.entries(candidates[part])) {
      if (asked && !asked.has(field)) {
        continue
      }
      sources[part][field] = value
      if (typeof value === "string") {
        segments.push({ part, field, slot: null })
        texts.push(value)
        continue
      }
      docTextSlots(value).forEach((slot, index) => {
        segments.push({ part, field, slot: index })
        texts.push(slot.text)
      })
    }
  }

  const paths = await activePathsIn(container, locale, REGISTRY_TYPES[unit.seo], [input.entity_id])
  return {
    entity_type: entity,
    entity_id: input.entity_id,
    locale,
    overwrite,
    model,
    sources,
    segments,
    texts,
    slug: !paths.has(input.entity_id) || overwrite,
    skipped,
  }
}
