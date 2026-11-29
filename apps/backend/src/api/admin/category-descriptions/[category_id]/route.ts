import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  readCategoryDescription,
  setCategoryDescriptionWorkflow,
} from "../../../../workflows/catalog/category-description"
import {
  adminTranslationView,
  saveAdminTranslation,
  translationLocaleOfRequest,
} from "../../../http/translation-admin"
import { categoryExtensionIdOf } from "../../../http/translation-sources"
import type { AdminPostCategoryDescriptionType } from "../validators"

/**
 * GET /admin/category-descriptions/:category_id (adr/0075): the category's
 * plain text and its document, null when it has plain text only (the
 * panel's editor then opens the text's paragraphs). `?locale=en`: the
 * document's language row (adr/0089).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["category_id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    const sourceId = await categoryExtensionIdOf(req.scope, id)
    res.json(await adminTranslationView(req.scope, "category_extension", sourceId, locale))
    return
  }
  res.json({ description: await readCategoryDescription(req.scope, id) })
}

/**
 * POST /admin/category-descriptions/:category_id (adr/0075): the category's
 * text as a document; its plain text becomes Medusa's `description`.
 * `?locale=en` writes the document in English only; Medusa's text is untouched.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostCategoryDescriptionType>,
  res: MedusaResponse
): Promise<void> {
  const id = req.params["category_id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    const sourceId = await categoryExtensionIdOf(req.scope, id)
    res.json(await saveAdminTranslation(req, "category_extension", sourceId, locale))
    return
  }
  await setCategoryDescriptionWorkflow(req.scope).run({
    input: { category_id: id, description_doc: req.validatedBody.description_doc },
  })
  res.json({ description: await readCategoryDescription(req.scope, id) })
}
