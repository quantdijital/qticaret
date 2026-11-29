import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { localeSlugsOf } from "../../../../../../../workflows/seo/locale-slugs/records"
import {
  removeLocaleSlugWorkflow,
  setLocaleSlugWorkflow,
} from "../../../../../../../workflows/seo/locale-slugs/workflows"
import { clearTranslationSummaryCache } from "../../../../../../../workflows/translations/status/summary-cache"
import { slugOwner } from "../owner"
import type { AdminPutLocaleSlugType } from "../validators"

/**
 * Sets or changes a record's slug in a language (docs/24 §3 C3): a changed
 * one leaves the old path with a 301 within that language (K11).
 */
export async function PUT(
  req: AuthenticatedMedusaRequest<AdminPutLocaleSlugType>,
  res: MedusaResponse
): Promise<void> {
  const owner = await slugOwner(req)
  await setLocaleSlugWorkflow(req.scope).run({
    input: { ...owner, locale: req.params["locale"] ?? "", slug: req.validatedBody.slug },
  })
  clearTranslationSummaryCache()
  res.json({ slugs: await localeSlugsOf(req.scope, owner) })
}

/** Takes the record's URL in a language away: no page there until a slug is set again (K10). */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const owner = await slugOwner(req)
  await removeLocaleSlugWorkflow(req.scope).run({
    input: { ...owner, locale: req.params["locale"] ?? "" },
  })
  clearTranslationSummaryCache()
  res.json({ slugs: await localeSlugsOf(req.scope, owner) })
}
