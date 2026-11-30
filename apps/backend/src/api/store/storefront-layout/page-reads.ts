import type { MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { PAGE_ID, readStoredLayoutTexts } from "../../../lib/storefront/layout"
import type { layoutRow } from "../../../workflows/storefront/layout"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import {
  contentPageOf,
  ownsSections,
  pageDesignWith,
  storePageLayout,
} from "../../../workflows/storefront/layout-page-read"
import { draftLayoutTexts } from "../../../workflows/storefront/layout-texts-draft"
import type { ShownPage } from "../../../workflows/storefront/layout-page-read"

type Row = NonNullable<Awaited<ReturnType<typeof layoutRow>>>

/**
 * The live content page a public or signed-link read names (adr/0073 §6),
 * else null. Every page not to be seen reads alike (security review
 * 2026-11-19, S1): a draft, a deleted one, a post, a malformed id or none
 * such are one answer, so the read tells no one which pages exist.
 */
export async function livePageId(req: MedusaStoreRequest): Promise<string | null> {
  const id = req.params["id"] ?? ""
  const page = PAGE_ID.test(id) ? await contentPageOf(req.scope, id) : null
  return page?.live ? page.id : null
}

/**
 * The content page the editor's live session names (adr/0073 §5): a
 * page's id (`cnt_…`), in draft or live, never a post's. A malformed one,
 * or none such, is a 404 (the session is staff's own).
 */
export async function namedPage(req: MedusaStoreRequest): Promise<{ id: string; live: boolean }> {
  const id = req.params["id"] ?? ""
  const page = PAGE_ID.test(id) ? await contentPageOf(req.scope, id) : null
  if (!page) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "content.unknown")
  }
  return page
}

/**
 * A content page's layout in the draft as the storefront would show it
 * (signed link, live session). In another storefront language (`locale`,
 * checked by the caller; adr/0089 Ek C5) the draft's texts last saved in
 * it, as the published page holds its live ones (`pageDesignIn`): a
 * section without a required text left out, an optional one missing left
 * out of it; a page the draft does not lay out of its own sections is
 * null there, never its Turkish text.
 */
export async function draftPageLayout(
  req: MedusaStoreRequest,
  row: Row,
  id: string,
  locale: string = CATALOG_LOCALE
): Promise<ShownPage> {
  const channels = req.publishable_key_context.sales_channel_ids
  const design = readStoredLayoutTexts(row.draft)
  if (locale === CATALOG_LOCALE) {
    return storePageLayout(req.scope, design, id, channels)
  }
  if (!ownsSections(design, id)) {
    return null
  }
  const shown = pageDesignWith(design, id, await draftLayoutTexts(req.scope, locale))
  return shown
    ? storePageLayout(req.scope, shown, id, channels, new Date(), undefined, locale)
    : null
}
