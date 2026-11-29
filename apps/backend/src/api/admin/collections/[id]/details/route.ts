import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { setCollectionDetailsWorkflow } from "../../../../../workflows/catalog/collection-details"
import {
  adminTranslationView,
  saveAdminTranslation,
  translationLocaleOfRequest,
} from "../../../../http/translation-admin"
import { collectionExtensionIdOf } from "../../../../http/translation-sources"
import { readCollection } from "../../../collection-board/read"
import type { AdminPostCollectionDetailsType } from "./validators"

/**
 * GET /admin/collections/:id/details?locale=en (adr/0089): the collection's
 * text and cover alt in that language. The default language's details are
 * the collection board's (`readCollection`).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (!locale) {
    res.json({ collection: await readCollection(req.scope, id) })
    return
  }
  const sourceId = await collectionExtensionIdOf(req.scope, id)
  res.json(await adminTranslationView(req.scope, "collection_extension", sourceId, locale))
}

/**
 * POST /admin/collections/:id/details: the collection's text, visibility
 * and picture, which Medusa's collection has no field for. Its title and
 * handle are Medusa's (`POST /admin/collections/:id`). `?locale=en` writes
 * the text and cover alt in English only.
 */
export async function POST(
  req: MedusaRequest<AdminPostCollectionDetailsType>,
  res: MedusaResponse
): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    const sourceId = await collectionExtensionIdOf(req.scope, id)
    res.json(await saveAdminTranslation(req, "collection_extension", sourceId, locale))
    return
  }
  await setCollectionDetailsWorkflow(req.scope).run({
    input: { collection_id: id, ...req.validatedBody },
  })
  res.json({ collection: await readCollection(req.scope, id) })
}
