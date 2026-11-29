import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { CATALOG_EXTENSION_MODULE } from "../../../../modules/catalog-extension"
import type CatalogExtensionModuleService from "../../../../modules/catalog-extension/service"
import { setCategoryImageWorkflow } from "../../../../workflows/catalog/category-images"
import {
  adminTranslationView,
  saveAdminTranslation,
  translationLocaleOfRequest,
} from "../../../http/translation-admin"
import { categoryImageIdOf } from "../../../http/translation-sources"
import type { AdminPostCategoryImageType } from "../validators"

/**
 * GET /admin/category-images/:category_id: the category's picture, null
 * without one; `?locale=en`, its alt text's language row (adr/0089).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["category_id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  const sourceId = await categoryImageIdOf(req.scope, id)
  if (locale) {
    res.json(await adminTranslationView(req.scope, "category_image", sourceId, locale))
    return
  }
  const [row] = sourceId
    ? await req.scope
        .resolve<CatalogExtensionModuleService>(CATALOG_EXTENSION_MODULE)
        .listCategoryImages({ id: sourceId }, { select: ["category_id", "url", "alt"], take: 1 })
    : []
  res.json({ image: row ? { category_id: row.category_id, url: row.url, alt: row.alt } : null })
}

/**
 * POST /admin/category-images/:category_id (adr/0046 Ek 2026-11-04): the
 * category's picture from the media library, or `image: null` to take it
 * off. The storefront's category cards and mega menu show it. `?locale=en`
 * writes its alt text in English only (`{ alt }`).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostCategoryImageType>,
  res: MedusaResponse
): Promise<void> {
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    const sourceId = await categoryImageIdOf(req.scope, req.params["category_id"] ?? "")
    res.json(await saveAdminTranslation(req, "category_image", sourceId, locale))
    return
  }
  const { result } = await setCategoryImageWorkflow(req.scope).run({
    input: {
      category_id: req.params["category_id"] ?? "",
      image: req.validatedBody.image,
    },
  })
  res.json({ image: result.image ? { category_id: result.category_id, ...result.image } : null })
}
