import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { publishedLayout } from "../../../workflows/storefront/layout-read"
import { varyOnPublishableKey } from "../../../lib/http/vary"
import { storefrontLocale } from "../../http/store-locale"

/**
 * GET /store/storefront-layout (adr/0049): the published design (else the
 * default one) as the storefront shows it now: sections showing at this
 * moment, links and images resolved, only live records, the shop's
 * details in place, the sale and best-seller rails' products picked for the
 * key's sales channels. Held a minute in process; a publication shows at once.
 * `?locale=en` (adr/0089 Ek C5): the design in that language, its texts
 * only, with which of its pages are whole in it (`translation`).
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse): Promise<void> {
  const locale = storefrontLocale(req)
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  varyOnPublishableKey(res)
  res.json({
    layout: await publishedLayout(req.scope, req.publishable_key_context.sales_channel_ids, locale),
  })
}
