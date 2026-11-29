import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { authorPostCounts, authorsByIds } from "../../../../../workflows/content/author-reads"
import { storeAuthorDetail } from "../../authors"
import { authorsInLanguage } from "../../term-language"
import { storefrontLocale } from "../../../../http/store-locale"
import { varyOnPublishableKey } from "../../../../../lib/http/vary"

/**
 * `GET /store/content/authors/:id` (adr/0060): a blog author's page, as
 * resolve found it: who, their photo, bio and links, and how many live
 * posts they have (the storefront lists them with `?author=`). Their
 * staff account is never shown.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  const locale = storefrontLocale(req)
  // adr/0089: `?locale=en` gives their title and bio in English, none where there is none
  const row = (await authorsInLanguage(req.scope, await authorsByIds(req.scope, [id]), locale)).get(
    id
  )
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "content.author_unknown")
  }
  const [author, live] = await Promise.all([
    storeAuthorDetail(req.scope, row),
    // In another language their posts are those served there
    authorPostCounts(req.scope, [id], { live: true, locale }),
  ])
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  varyOnPublishableKey(res)
  res.json({ author: { ...author, post_count: live.get(id) ?? 0 } })
}
