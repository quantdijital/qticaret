import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { storeProductAddons } from "../../../../../workflows/addons/views"
import { varyOnPublishableKey } from "../../../../../lib/http/vary"
import { CATALOG_LOCALE } from "../../../../../lib/seo/locales"
import { storefrontLocale } from "../../../../http/store-locale"
import { addonsInLocale } from "./language"

/**
 * GET /store/products/:id/addons (adr/0052): the product's add-ons for
 * its page; behind the shop's `catalog.addons` flag. `?locale=en`
 * (adr/0089): their texts in English, null where there is none, with
 * `translation.complete`; prices are always the source's.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse): Promise<void> {
  const productId = req.params["id"] ?? ""
  const addons = await storeProductAddons(
    req.scope,
    productId,
    req.publishable_key_context.sales_channel_ids
  )
  const locale = storefrontLocale(req)
  res.setHeader("Cache-Control", "public, max-age=60")
  varyOnPublishableKey(res)
  res.json(
    locale === CATALOG_LOCALE
      ? { addons }
      : await addonsInLocale(req.scope, productId, addons, locale)
  )
}
