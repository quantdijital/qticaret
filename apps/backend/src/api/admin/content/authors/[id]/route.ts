import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  deleteAuthorWorkflow,
  saveAuthorWorkflow,
} from "../../../../../workflows/content/author-workflows"
import {
  adminTranslationView,
  saveAdminTranslation,
  translationLocaleOfRequest,
} from "../../../../http/translation-admin"
import { readAuthor } from "../read"
import type { AdminUpdateContentAuthorType } from "../validators"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    // adr/0089: the author's title and bio in that language
    res.json(await adminTranslationView(req.scope, "content_author", id, locale))
    return
  }
  res.json({ author: await readAuthor(req.scope, id) })
}

/** Fields left out keep their values; a new handle leaves a page with live posts its old path to redirect. */
export async function POST(
  req: MedusaRequest<AdminUpdateContentAuthorType>,
  res: MedusaResponse
): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    // adr/0089: the language row's title and bio only; the person's name is not translated
    res.json(await saveAdminTranslation(req, "content_author", id, locale))
    return
  }
  await saveAuthorWorkflow(req.scope).run({ input: { id, values: req.validatedBody } })
  res.json({ author: await readAuthor(req.scope, id) })
}

/** Never refused for their posts: the posts are left without an author. */
export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  const { result } = await deleteAuthorWorkflow(req.scope).run({ input: id })
  res.json({ id, object: "content_author", deleted: true, unlinked: result.unlinked })
}
