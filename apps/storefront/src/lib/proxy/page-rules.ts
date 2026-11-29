import { pathTo } from "@qticaret/ui/routes"
import { GONE_PAGE_PATH, NOT_FOUND_PAGE_PATH } from "../seo/gone"
import { isDrawnIn, isSitePage } from "../seo/locale-gate"
import type { LocaleRoute } from "../seo/locale-prefix"

/** The address the page renders, query included; set here, never taken from the browser. */
export const URL_HEADER = "x-qt-url"

/**
 * A design preview's token (adr/0049) or the theme editor's live session's
 * (adr/0065): set here only, so the frame shows the draft's header and footer.
 */
export const LAYOUT_PREVIEW_HEADER = "x-qt-layout-preview"

// The draft's page, or its quick view dialog's answers (`/hizli-bakis`): the dialog asks from the
// browser, so its request carries the token only in its own address (adr/0049 Ek 2026-11-15).
// A signed design link (`sfl_`), a saved look's link (`sfd_`, adr/0064) or the theme editor's
// live session (`sfs_`, adr/0065 §1)
export const LAYOUT_PREVIEW =
  /^\/onizleme\/((?:sfl_[0-9A-Za-z]{1,40}|sfd_[0-9A-Za-z]{1,40}|sfs_[0-9a-f]{32})\.[0-9a-z]{1,12}\.[\w-]{43})(?:\/hizli-bakis)?$/

/** A signed preview's page (`/onizleme/<token>`): a draft product, content entry or design. */
export const isPreviewPath = (pathname: string) => pathname.startsWith(`${pathTo("preview")}/`)

/**
 * A turned-on language's storefront page the storefront draws wholly in it
 * (docs/24 C8): its own meta gates it page by page, no blanket header.
 */
export const isGatedByPage = ({ locale, key }: LocaleRoute): boolean =>
  key !== null && isSitePage(key) && isDrawnIn(locale, key)

/** The storefront's own pages for a removed and a missing address: the proxy rewrites to them. */
export const isFallbackPage = (pathname: string) =>
  pathname === GONE_PAGE_PATH || pathname === NOT_FOUND_PAGE_PATH

/** Where a card provider sends the shopper back (D7): possibly inside its own frame on our page. */
export const isPaymentReturn = (pathname: string) =>
  pathname === pathTo("checkoutReturn") || pathname.startsWith(`${pathTo("checkoutReturn")}/`)
