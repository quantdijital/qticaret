import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { setProductCatalogWorkflow } from "../../../../../workflows/catalog/set-product-catalog"
import {
  adminTranslationView,
  productExtensionIdOf,
  saveAdminTranslation,
  translationLocaleOfRequest,
} from "../../../../http/translation-admin"
import { readProductCatalog } from "./read"
import type { AdminPostProductCatalogType } from "./validators"

const idOf = (req: AuthenticatedMedusaRequest): string => req.params["id"] ?? ""

/** The product's catalog fields (F3.1); `?locale=en` its own texts in English (adr/0089). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    const sourceId = await productExtensionIdOf(req.scope, idOf(req))
    res.json(await adminTranslationView(req.scope, "product_extension", sourceId, locale))
    return
  }
  res.json(await readProductCatalog(req.scope, idOf(req)))
}

/**
 * Saves the fields sent; fields left out keep their values, null clears
 * one. `?locale=en` writes the long and short description and the badge
 * in English over the Turkish ones, which must be saved first.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostProductCatalogType>,
  res: MedusaResponse
): Promise<void> {
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    const sourceId = await productExtensionIdOf(req.scope, idOf(req))
    res.json(await saveAdminTranslation(req, "product_extension", sourceId, locale))
    return
  }
  await setProductCatalogWorkflow(req.scope).run({
    input: { product_id: idOf(req), ...req.validatedBody },
  })
  res.json(await readProductCatalog(req.scope, idOf(req)))
}
