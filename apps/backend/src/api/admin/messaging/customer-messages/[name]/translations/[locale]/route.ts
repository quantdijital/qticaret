import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { editableTemplate } from "../../../../../../../lib/messaging/editable/registry"
import { messageTranslationLocaleOf } from "../../../../../../../lib/messaging/locale"
import {
  customerMessageView,
  saveTemplateTextsWorkflow,
} from "../../../../../../../workflows/messaging/template-texts"
import type { AdminPostTemplateTranslationType } from "../../../validators"

/**
 * POST /admin/messaging/customer-messages/:name/translations/:locale
 * (docs/24 E3): the shop's words for a customer message in another
 * language, checked as the Turkish ones are against that language's
 * platform words. A person's save is approved (adr/0089 §4) and its sends
 * use it; the switch stays the Turkish row's. Owner and admin, as the
 * Turkish save.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostTemplateTranslationType>,
  res: MedusaResponse
): Promise<void> {
  const name = req.params["name"] ?? ""
  const locale = messageTranslationLocaleOf(req.params["locale"])
  if (!editableTemplate(name)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "messaging.template_unknown")
  }
  await saveTemplateTextsWorkflow(req.scope).run({
    input: {
      template: name,
      values: req.validatedBody,
      actor_id: req.auth_context.actor_id || null,
      locale,
    },
  })
  res.json({ customer_message: await customerMessageView(req.scope, name, locale) })
}
