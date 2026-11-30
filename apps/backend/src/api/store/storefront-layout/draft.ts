import type { MedusaStoreRequest } from "@medusajs/framework/http"
import { readStoredLayout } from "../../../lib/storefront/layout"
import type { LayoutTextMap } from "../../../lib/storefront/layout-texts"
import { layoutPagesComplete, localizedLayout } from "../../../lib/storefront/layout-texts-localize"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import type { layoutRow } from "../../../workflows/storefront/layout"
import { storeLayout } from "../../../workflows/storefront/layout-read"
import { layoutTextRow } from "../../../workflows/storefront/layout-texts"
import { draftMenus } from "../../../workflows/storefront/menus-read"
import { draftMenusIn } from "../../../workflows/storefront/menus-localized"

type Row = NonNullable<Awaited<ReturnType<typeof layoutRow>>>

const asMap = (value: unknown): LayoutTextMap =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as LayoutTextMap) : {}

/**
 * The draft as the storefront would show it (adr/0049, adr/0065): through
 * today's schema (a draft saved before a group existed shows it empty),
 * its theme in its settings, a menu set it carries (adr/0063 §3) printed
 * as the live menus are, for the storefront to show instead. Shared by the
 * signed design link and the editor's live session.
 *
 * In another storefront language (`locale`, checked by the caller; adr/0089
 * Ek C5) the draft holds that language's draft texts, as the published
 * design holds its live ones (`publishedLayout`): a section without a
 * required text is left out, and `translation` says which pages are whole.
 * A menu set the draft carries comes in that language too, each menu with
 * the words of the live menu in its place (`draftMenusIn`: the publication
 * keeps them there); none: the storefront shows the live menus in it.
 */
export async function draftLayout(req: MedusaStoreRequest, row: Row, locale = CATALOG_LOCALE) {
  const channels = req.publishable_key_context.sales_channel_ids
  const draft = readStoredLayout(row.draft)
  if (locale === CATALOG_LOCALE) {
    const [layout, menus] = await Promise.all([
      storeLayout(req.scope, draft, channels),
      draft.settings.menus ? draftMenus(req.scope, draft.settings.menus) : null,
    ])
    return { ...layout, settings: { ...layout.settings, menus } }
  }
  const texts = asMap((await layoutTextRow(req.scope, locale))?.draft)
  const { document, reports } = localizedLayout(draft, texts)
  const [layout, menus] = await Promise.all([
    storeLayout(req.scope, document, channels, new Date(), undefined, locale),
    draft.settings.menus ? draftMenusIn(req.scope, draft.settings.menus, locale) : null,
  ])
  return {
    ...layout,
    settings: { ...layout.settings, menus },
    translation: {
      locale,
      pages: layoutPagesComplete(reports),
      incomplete: reports.filter((report) => !report.complete).map((report) => report.key),
    },
  }
}
