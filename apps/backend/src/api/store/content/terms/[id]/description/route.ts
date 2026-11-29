import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  currentListingDoc,
  listingDescriptionHtml,
} from "../../../../../../lib/catalog/listing-description"
import { CONTENT_MODULE } from "../../../../../../modules/content"
import type ContentModuleService from "../../../../../../modules/content/service"
import { postCounts } from "../../../../../../workflows/content/term-reads"
import { CATALOG_LOCALE } from "../../../../../../lib/seo/locales"
import { storefrontLocale } from "../../../../../http/store-locale"
import { termsInLanguage } from "../../../term-language"

/**
 * GET /store/content/terms/:id/description (adr/0075 Ek 2026-11-24): a
 * blog category's or tag's text for the foot of its archive: as the shop
 * formatted it, rendered on the server (`description_html`), and its plain
 * text (`description`), shown when there is no document. A document whose
 * text is no longer the term's (changed by an import) is stale and not
 * rendered. A term with no live post is not found, as it is not listed.
 * The same for everyone; kept a minute.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const id = req.params["id"] ?? ""
  const [found] = await req.scope
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listContentTerms({ id }, { select: ["id", "name", "description", "description_doc"], take: 1 })
  // adr/0089: another language's text, or not found when the term is not served in it
  const locale = storefrontLocale(req)
  const term =
    found && locale !== CATALOG_LOCALE
      ? (await termsInLanguage(req.scope, [found], locale)).get(found.id)
      : found
  const live = term ? await postCounts(req.scope, [term.id], { live: true, locale }) : null
  if (!term || (live?.get(term.id) ?? 0) === 0) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "content.term_unknown")
  }
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  res.vary("x-publishable-api-key")
  const doc = currentListingDoc(term.description_doc, term.description)
  res.json({
    term_id: term.id,
    description: term.description,
    description_html: listingDescriptionHtml(doc),
  })
}
