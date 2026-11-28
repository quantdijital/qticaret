import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { resolveStorefrontPath } from "../../../../workflows/seo/redirects/resolve"
import type { StoreGetSeoResolveType } from "../validators"
import { varyOnPublishableKey } from "../../../../lib/http/vary"
import { storefrontLocale } from "../../../http/store-locale"

/**
 * `GET /store/seo/resolve?path=&locale=` (docs/13 §4): what the storefront
 * does with a path: show a page, redirect (the end of any chain, in one
 * hop), answer 410 or 404. The path is read in `locale`, a storefront
 * language (Turkish without one; another is 400), and its redirects stay
 * in it (docs/24 §3 B-4). Shared caches may keep the answer a minute; a
 * rule saved reaches visitors within that.
 */
export async function GET(
  req: MedusaRequest<unknown, StoreGetSeoResolveType>,
  res: MedusaResponse
): Promise<void> {
  const { path } = req.validatedQuery as StoreGetSeoResolveType
  const locale = storefrontLocale(req)
  const resolution = await resolveStorefrontPath(req.scope, path, { cache: true, locale })
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  // Added to CORS's `Vary: Origin`, not in its place
  varyOnPublishableKey(res)
  res.json(resolution)
}
