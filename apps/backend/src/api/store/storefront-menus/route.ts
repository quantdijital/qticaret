import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import { storeMenusIn } from "../../../workflows/storefront/menus-localized"
import { storeMenus } from "../../../workflows/storefront/menus-read"
import { storefrontLocale } from "../../http/store-locale"
import { varyOnPublishableKey } from "../../../lib/http/vary"

/**
 * GET /store/storefront-menus (adr/0049): the storefront's menus, each
 * link with its current name and live path. A link to a record gone or
 * not live, or to a legal text not published, is left out. The storefront
 * gives its own pages and legal texts their addresses. `?locale=en`
 * (adr/0089 Ek C5): the menus in that language, a link without its words
 * or its record's path there left out (docs/24 K22).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const locale = storefrontLocale(req)
  const menus =
    locale === CATALOG_LOCALE ? await storeMenus(req.scope) : await storeMenusIn(req.scope, locale)
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  varyOnPublishableKey(res)
  res.json({ menus })
}
