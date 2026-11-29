import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { contentLocaleOf } from "../../../lib/translations/locales"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import { adminMenuTexts } from "../../../workflows/storefront/menus-localized"
import { adminMenus } from "../../../workflows/storefront/menus-read"
import { saveStorefrontMenuWorkflow } from "../../../workflows/storefront/menus"
import type { AdminPostStorefrontMenuType } from "./validators"

/**
 * GET /admin/storefront-menus (adr/0049): every menu with its links, each
 * with what it shows now and whether it is broken (its record gone or not
 * live, its legal text not published). With `?locale=en` (adr/0089 Ek
 * C5): every menu's words in that language beside the default language's,
 * and how many it misses.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const locale = contentLocaleOf(req.query["locale"])
  if (locale !== CATALOG_LOCALE) {
    res.json({ locale, texts: await adminMenuTexts(req.scope, locale) })
    return
  }
  res.json({ menus: await adminMenus(req.scope) })
}

/** POST /admin/storefront-menus: a new menu with its links. */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostStorefrontMenuType>,
  res: MedusaResponse
): Promise<void> {
  const { result } = await saveStorefrontMenuWorkflow(req.scope).run({
    input: req.validatedBody,
  })
  const menu = (await adminMenus(req.scope)).find((each) => each.id === result.id)
  res.status(201).json({ menu })
}
