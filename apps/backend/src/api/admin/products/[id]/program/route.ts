import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { ProgramType } from "../../../../../lib/booking/program"
import { setProgramWorkflow } from "../../../../../workflows/booking/program"
import { readProgram } from "../../../../../workflows/booking/program-view"
import {
  adminTranslationView,
  saveAdminTranslation,
  translationLocaleOfRequest,
} from "../../../../http/translation-admin"
import { bookableIdOf } from "../../../../http/translation-sources"

const idOf = (req: AuthenticatedMedusaRequest): string => req.params["id"] ?? ""

/**
 * GET /admin/products/:id/program: a dated product's steps (adr/0078).
 * `?locale=en`: the steps' texts in that language (adr/0089).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    const sourceId = await bookableIdOf(req.scope, idOf(req))
    res.json(await adminTranslationView(req.scope, "bookable", sourceId, locale))
    return
  }
  res.json(await readProgram(req.scope, idOf(req)))
}

/**
 * POST /admin/products/:id/program: the whole program; no steps clears it.
 * `?locale=en`: `{ program: { steps: [{ label, title, body, image_alt }] } }`,
 * one per Turkish step; the unit, pictures and tags stay the Turkish ones.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<ProgramType>,
  res: MedusaResponse
): Promise<void> {
  const locale = translationLocaleOfRequest(req)
  if (locale) {
    const sourceId = await bookableIdOf(req.scope, idOf(req))
    res.json(await saveAdminTranslation(req, "bookable", sourceId, locale))
    return
  }
  await setProgramWorkflow(req.scope).run({
    input: { product_id: idOf(req), program: req.validatedBody },
  })
  res.json(await readProgram(req.scope, idOf(req)))
}
