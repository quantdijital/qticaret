import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { storeContentEntry } from "../../../../../content/read"
import { sessionRow } from "../../../../access"
import { draftPageLayout, namedPage } from "../../../../page-reads"
import { storefrontLocale } from "../../../../../../http/store-locale"

/**
 * GET /store/storefront-layout/session/:token/pages/:id (adr/0073 §5, §6):
 * a content page, in draft or live, with its layout in the draft as last
 * saved (a page with no entry: its text as sections, adr/0073 Ek
 * 2026-11-19 (2) K1), for the theme editor's live preview: the shop
 * designs a new page before it goes live. The page comes as `GET
 * /store/content/:id` gives a
 * live one. Opens only as the session's own read does (adr/0065 §1); a
 * page that is not one is a 404. Never kept by anyone. `?locale=en`
 * (adr/0089 Ek C5): the page and its layout in that storefront language,
 * the draft's texts saved in it in place (`draftPageLayout`); a page with
 * no approved, whole row there is a 404 as on the storefront, never its
 * Turkish text. A language the storefront does not serve is a 400.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store")
  const locale = storefrontLocale(req)
  const { row, edition } = await sessionRow(req)
  const page = await namedPage(req)
  const [layout, entry] = await Promise.all([
    draftPageLayout(req, row, page.id, locale),
    storeContentEntry(req.scope, page.id, { draft: true, locale }),
  ])
  res.json({ page: layout, entry, edition })
}
