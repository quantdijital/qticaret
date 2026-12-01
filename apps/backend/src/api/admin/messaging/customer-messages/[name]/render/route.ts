import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { withBlockMarks } from "../../../../../../lib/email-design/marks"
import { requestMessageLocaleOf } from "../../../../../../lib/messaging/locale"
import { bodyTemplate } from "../../../../../../workflows/messaging/template-body"
import { renderTemplateBodyDraft } from "../../../../../../workflows/messaging/template-body-save"
import type { AdminRenderTemplateBodyType } from "../../validators"

/**
 * POST /admin/messaging/customer-messages/:name/render (docs/27 M3): the
 * block editor's live preview of a layout not yet saved, drawn with the
 * template's made-up sample. `{ subject, preheader, html, text, bytes,
 * clipped }`. Writes nothing, but checks as a save does; a budget per
 * person (`api/http/messaging-routes.ts`). Never cached. Each block's
 * sections carry its id as a class for the editor's canvas (`marks.ts`).
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminRenderTemplateBodyType>,
  res: MedusaResponse
): Promise<void> {
  const name = req.params["name"] ?? ""
  if (!bodyTemplate(name)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "messaging.template_unknown")
  }
  const rendered = await withBlockMarks(() =>
    renderTemplateBodyDraft(req.scope, {
      template: name,
      body: req.validatedBody.body,
      locale: requestMessageLocaleOf(req.validatedBody.locale),
    })
  )
  res.setHeader("Cache-Control", "no-store")
  res.json(rendered)
}
