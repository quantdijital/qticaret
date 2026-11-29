import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  adminTranslationView,
  saveAdminTranslation,
  translationLocaleOfRequest,
} from "../../../http/translation-admin"
import { deleteContentWorkflow, saveContentWorkflow } from "../../../../workflows/content/workflows"
import { readContentEntry } from "../read"
import type { AdminUpdateContentType } from "../validators"

/** `?locale=en`: the entry's English row (adr/0089); none, the entry as before. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    res.json(await adminTranslationView(req.scope, "content_entry", id, locale))
    return
  }
  res.json({ entry: await readContentEntry(req.scope, id) })
}

/**
 * Fields left out keep their values (a post's terms too); a new handle
 * leaves the old path to redirect. `?locale=en` writes the English row's
 * texts only; the Turkish entry is not touched.
 */
export async function POST(
  req: MedusaRequest<AdminUpdateContentType>,
  res: MedusaResponse
): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    res.json(await saveAdminTranslation(req, "content_entry", id, locale))
    return
  }
  const { category_id, tag_ids, ...values } = req.validatedBody
  await saveContentWorkflow(req.scope).run({
    input: { id, values, terms: { category_id, tag_ids } },
  })
  res.json({ entry: await readContentEntry(req.scope, id) })
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  await deleteContentWorkflow(req.scope).run({ input: id })
  res.json({ id, object: "content_entry", deleted: true })
}
