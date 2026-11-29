import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { CATALOG_LOCALE } from "../../../../../lib/seo/locales"
import { contentLocaleOf, translationFieldsOf } from "../../../../../lib/translations"
import { SEO_FIELDS, isSeoEntityType } from "../../../../../workflows/seo/entities"
import type { SeoEntityType } from "../../../../../workflows/seo/entities"
import { pageSeoRows } from "../../../../../workflows/seo/steps/seo-meta-rows"
import { upsertSeoMetaWorkflow } from "../../../../../workflows/seo/upsert-seo-meta"
import type { AdminPutSeoMetaType } from "./validators"

function target(req: AuthenticatedMedusaRequest): { type: SeoEntityType; id: string } {
  const type = req.params["entity_type"] ?? ""
  if (!isSeoEntityType(type)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "seo.entity_type_unknown")
  }
  return { type, id: req.params["entity_id"] ?? "" }
}

/** `?locale=` (adr/0089): none is the default language, as before. */
const localeOf = (req: AuthenticatedMedusaRequest): string => contentLocaleOf(req.query["locale"])

/**
 * The page's own SEO fields, or null fields when it has none (the
 * templates apply). Another language answers its own row's translated
 * fields and review state, never the default language's (adr/0089).
 */
async function readSeo(
  req: AuthenticatedMedusaRequest,
  type: SeoEntityType,
  id: string,
  locale: string
): Promise<Record<string, unknown>> {
  const { row } = await pageSeoRows(req.scope, type, id, locale)
  if (locale === CATALOG_LOCALE) {
    const values = row as Record<string, string | null> | null
    return { seo: Object.fromEntries(SEO_FIELDS.map((field) => [field, values?.[field] ?? null])) }
  }
  return {
    locale,
    seo: translationFieldsOf("seo_meta", row),
    translation_status: row?.translation_status ?? null,
  }
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { type, id } = target(req)
  res.json(await readSeo(req, type, id, localeOf(req)))
}

/** Saves the fields sent (adr/0015); duplicate titles or descriptions come back as a warning. */
export async function PUT(
  req: AuthenticatedMedusaRequest<AdminPutSeoMetaType>,
  res: MedusaResponse
): Promise<void> {
  const { type, id } = target(req)
  const locale = localeOf(req)
  const { result } = await upsertSeoMetaWorkflow(req.scope).run({
    // A person saves in the panel (adr/0089 §4)
    input: { entity_type: type, entity_id: id, values: req.validatedBody, locale, actor: "human" },
  })
  res.json({ ...(await readSeo(req, type, id, locale)), duplicates: result.duplicates })
}
