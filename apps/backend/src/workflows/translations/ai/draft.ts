import { z } from "@medusajs/framework/zod"
import { AdminPutSeoMeta } from "../../../api/admin/seo/[entity_type]/[entity_id]/validators"
import { segmentCode } from "../../../lib/ai/translation"
import { isCleanText } from "../../../lib/security/text"
import { isValidSlug } from "../../../lib/seo/slug"
import { slugFromTitle } from "../../../lib/seo/locale-paths"
import { withDocTexts } from "../../../lib/translations/doc-text"
import type { TranslationPlan, TranslationPart } from "./plan"
import { TRANSLATION_UNITS } from "./units"

/**
 * An AI answer turned into what is written (docs/24 C7): each field's
 * value put back together from its segments (a document's words into a
 * copy of its source, so its structure, marks, links and pictures are
 * the source's), then held to the schema a person's language write of
 * that field goes through (api/http/translation-validators.ts, the SEO
 * route's). A value the schema refuses refuses the draft: nothing is
 * written half. The slug is a suggestion from the translated title,
 * written only when a person approves (K14).
 */

export interface TranslationDraft {
  model: Record<string, unknown>
  seo: Record<string, unknown>
  core: Record<string, string>
  slug: string | null
}

export type DraftResult = { draft: TranslationDraft } | { problems: string[] }

// A core text (a product's title, a category's name) as Medusa keeps it, cleaned as ours
const CORE_TEXT = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => isCleanText(value))

/** Each field's value from the translated segments (`t1`… by plan order). */
function valuesOf(
  plan: TranslationPlan,
  translated: Readonly<Record<string, string>>
): Record<TranslationPart, Record<string, unknown>> {
  const texts: Record<string, string[]> = {}
  plan.segments.forEach((segment, index) => {
    const key = `${segment.part}.${segment.field}`
    ;(texts[key] ??= []).push(translated[segmentCode(index)] ?? "")
  })
  const values: Record<TranslationPart, Record<string, unknown>> = { core: {}, model: {}, seo: {} }
  for (const part of ["core", "model", "seo"] as const) {
    for (const [field, source] of Object.entries(plan.sources[part])) {
      const own = texts[`${part}.${field}`] ?? []
      values[part][field] = typeof source === "string" ? (own[0] ?? "") : withDocTexts(source, own)
    }
  }
  return values
}

export function translationDraftOf(
  plan: TranslationPlan,
  translated: Readonly<Record<string, string>>
): DraftResult {
  const values = valuesOf(plan, translated)
  const unit = TRANSLATION_UNITS[plan.entity_type]
  const problems: string[] = []

  let model: Record<string, unknown> = {}
  if (Object.keys(values.model).length > 0 && unit.schema) {
    const checked = unit.schema.safeParse(values.model)
    if (checked.success) {
      model = checked.data as Record<string, unknown>
    } else {
      problems.push(...checked.error.issues.map((issue) => `model.${issue.path.join(".")}.schema`))
    }
  }
  let seo: Record<string, unknown> = {}
  if (Object.keys(values.seo).length > 0) {
    const checked = AdminPutSeoMeta.safeParse(values.seo)
    if (checked.success) {
      seo = Object.fromEntries(
        Object.entries(checked.data).filter(([, value]) => value !== undefined && value !== null)
      )
    } else {
      problems.push(...checked.error.issues.map((issue) => `seo.${issue.path.join(".")}.schema`))
    }
  }
  const core: Record<string, string> = {}
  for (const [field, value] of Object.entries(values.core)) {
    const checked = CORE_TEXT.safeParse(value)
    if (checked.success) {
      core[field] = checked.data
    } else {
      problems.push(`core.${field}.schema`)
    }
  }
  if (problems.length > 0) {
    return { problems: problems.slice(0, 20) }
  }

  const title = unit.title.part === "core" ? core[unit.title.field] : model[unit.title.field]
  const suggested = plan.slug && typeof title === "string" ? slugFromTitle(title) : ""
  return {
    draft: {
      model,
      seo,
      core,
      slug: suggested !== "" && isValidSlug(suggested) ? suggested : null,
    },
  }
}
