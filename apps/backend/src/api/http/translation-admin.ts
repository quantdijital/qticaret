import type { MedusaRequest } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import { CATALOG_LOCALE } from "../../lib/seo/locales"
import {
  TRANSLATION_MODELS,
  contentLocaleOf,
  translationCompleteness,
} from "../../lib/translations"
import type { TranslationModel, TranslationStatus } from "../../lib/translations"
import { saveTranslationWorkflow } from "../../workflows/translations/save-translation"
import { clearTranslationSummaryCache } from "../../workflows/translations/status/summary-cache"
import { languageRowOf, sourceRowOf, specOf } from "../../workflows/translations/target"
import { translationTargetOf } from "../../workflows/translations/targets"
import type { AdminTranslationBody } from "./translation-validators"

/**
 * The language an admin read or write of one of our records names
 * (`?locale=`); null for the default language, whose answer is today's.
 */
export function translationLocaleOfRequest(req: MedusaRequest): string | null {
  const locale = contentLocaleOf(req.query["locale"])
  return locale === CATALOG_LOCALE ? null : locale
}

/**
 * A record's row in `locale` for the panel (adr/0089 §6): its translated
 * fields only (null where the language has none, never the Turkish text),
 * its review state, and how complete it is against the source.
 */
export async function adminTranslationView(
  container: MedusaContainer,
  model: TranslationModel,
  sourceId: string | null,
  locale: string
) {
  const target = translationTargetOf(model)
  const source = sourceId ? await sourceRowOf(container, target, sourceId) : null
  if (sourceId && !source) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, target.unknown)
  }
  const row = source ? await languageRowOf(container, target, source.id, locale) : null
  const spec = source ? specOf(target, source) : { fields: [], required: [] }
  const fields = source ? spec.fields : TRANSLATION_MODELS[model].fields
  return {
    locale,
    translation: Object.fromEntries(fields.map((field) => [field, row?.[field] ?? null])),
    translation_status: (row?.["translation_status"] as TranslationStatus | undefined) ?? null,
    completeness: translationCompleteness(spec, source, row),
  }
}

/** Saves a person's language write from the panel (K14: the actor is human), then reads it back. */
export async function saveAdminTranslation(
  req: MedusaRequest,
  model: TranslationModel,
  sourceId: string | null,
  locale: string
) {
  if (!sourceId) {
    throw new ValidationError("translation.source_missing", { field: "locale" })
  }
  const { translation_status, ...values } = (req.validatedBody ?? {}) as AdminTranslationBody
  await saveTranslationWorkflow(req.scope).run({
    input: { model, source_id: sourceId, locale, values, translation_status, actor: "human" },
  })
  clearTranslationSummaryCache()
  return adminTranslationView(req.scope, model, sourceId, locale)
}

/** A product's extension row (its own texts' source), or null when it has none yet. */
export async function productExtensionIdOf(
  container: MedusaContainer,
  productId: string
): Promise<string | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "product_extension.id"],
    filters: { id: productId },
  })
  const product = data[0] as { product_extension?: { id: string } | null } | undefined
  if (!product) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "catalog.product_unknown")
  }
  return product.product_extension?.id ?? null
}
