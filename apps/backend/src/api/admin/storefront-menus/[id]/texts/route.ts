import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { translationLocaleOf } from "../../../../../lib/translations/locales"
import { saveMenuTextsWorkflow } from "../../../../../workflows/storefront/menu-texts"
import { adminMenuTexts } from "../../../../../workflows/storefront/menus-localized"
import type { AdminPostStorefrontMenuTextsType } from "../../validators"

/**
 * POST /admin/storefront-menus/:id/texts?locale=en (adr/0089 Ek C5): the
 * menu's words in that language saved whole (its title, its links' labels
 * and addresses by link key); live at once, as the menu's own save.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostStorefrontMenuTextsType>,
  res: MedusaResponse
): Promise<void> {
  const locale = translationLocaleOf(req.query["locale"])
  const id = req.params["id"] ?? ""
  await saveMenuTextsWorkflow(req.scope).run({
    input: {
      menu_id: id,
      locale,
      texts: req.validatedBody,
      actor: "human",
      user_id: req.auth_context.actor_id,
    },
  })
  const texts = (await adminMenuTexts(req.scope, locale)).find((menu) => menu.id === id)
  res.json({ locale, texts })
}
