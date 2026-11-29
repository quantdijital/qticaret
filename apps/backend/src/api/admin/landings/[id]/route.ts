import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  adminTranslationView,
  saveAdminTranslation,
  translationLocaleOfRequest,
} from "../../../http/translation-admin"
import {
  deleteLandingWorkflow,
  saveLandingWorkflow,
} from "../../../../workflows/content/landing-workflows"
import { readLanding } from "../read"
import type { AdminUpdateLandingType } from "../validators"

/** `?locale=en`: the page's English row (adr/0089); none, the page as before. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    res.json(await adminTranslationView(req.scope, "landing_page", id, locale))
    return
  }
  res.json({ landing: await readLanding(req.scope, id) })
}

/** Fields left out keep their values; a page's category and facet stay as made. */
export async function POST(
  req: MedusaRequest<AdminUpdateLandingType>,
  res: MedusaResponse
): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    res.json(await saveAdminTranslation(req, "landing_page", id, locale))
    return
  }
  await saveLandingWorkflow(req.scope).run({ input: { id, values: req.validatedBody } })
  res.json({ landing: await readLanding(req.scope, id) })
}

export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  await deleteLandingWorkflow(req.scope).run({ input: id })
  res.json({ id, object: "landing_page", deleted: true })
}
