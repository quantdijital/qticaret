import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { requestMessageLocaleOf } from "../../../../../../lib/messaging/locale"
import { bodyTemplate } from "../../../../../../workflows/messaging/template-body"
import { saveTemplateBodyWorkflow } from "../../../../../../workflows/messaging/template-body-save"
import { customerMessageView } from "../../../../../../workflows/messaging/template-texts"
import type { AdminPostTemplateBodyType } from "../../validators"

/**
 * POST /admin/messaging/customer-messages/:name/body (docs/27 M3): the
 * e-mail's layout in blocks, in a language (`locale`, none: Turkish), or
 * `null` to bring the classic layout back. Its words and switch are kept
 * as they are. Owner and admin, as the words.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostTemplateBodyType>,
  res: MedusaResponse
): Promise<void> {
  const name = req.params["name"] ?? ""
  if (!bodyTemplate(name)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "messaging.template_unknown")
  }
  const locale = requestMessageLocaleOf(req.validatedBody.locale)
  const { result } = await saveTemplateBodyWorkflow(req.scope).run({
    input: {
      template: name,
      body: req.validatedBody.body,
      actor_id: req.auth_context.actor_id || null,
      locale,
    },
  })
  // `warnings`: words that read like an advert (PR #583, D1); kept all the same
  res.json({
    customer_message: await customerMessageView(req.scope, name, locale),
    warnings: result.warnings,
  })
}
