import { NextResponse } from "next/server"
import type { NextRequest, ProxyConfig } from "next/server"
import { LANDING_COOKIE, landingCookieValue, landingOf } from "./lib/cart/landing"
import { panelOrigins, paymentFrameOrigins, paymentRedirectOrigins, storefrontEnv } from "./lib/env"
import { maintenanceGate } from "./lib/maintenance/gate"
import { isNextOwn } from "./lib/maintenance/rules"
import {
  GONE_HEADER,
  GONE_PAGE_PATH,
  NOT_FOUND_HEADER,
  NOT_FOUND_PAGE_PATH,
  goneResponse,
  notFoundResponse,
} from "./lib/seo/gone"
import { contentSecurityPolicy, newNonce } from "./lib/security/csp"
import { fileResponse } from "./lib/seo/file-response"
import { LOCALE_HEADER, localeRouteOf } from "./lib/seo/locale-prefix"
import type { LocaleRoute } from "./lib/seo/locale-prefix"
import { localeRecordOf } from "./lib/seo/locale-records"
import { isDrawnIn, isSitePage } from "./lib/seo/locale-gate"
import {
  backendFile,
  canonicalHostRedirect,
  indexNowFile,
  isCataloguePage,
  isFileName,
  normalizedPath,
  resolvesAt,
} from "./lib/seo/paths"
import { rateLimitedFor } from "./lib/store-api/busy"
import { enabledLocales } from "./lib/store-api/edge-locales"
import { rateLimitedResponse } from "./lib/store-api/busy-page"
import {
  backendFileResponse,
  edgeSite,
  reportNotFound,
  resolveForProxy,
} from "./lib/store-api/edge"
import { visitorIp } from "./lib/store-api/visitor"
import { REFRESH_PATH } from "./lib/refresh/contract"
import { pathTo } from "@qticaret/ui/routes"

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
const LAYOUT_PREVIEW =
  /^\/onizleme\/((?:sfl_[0-9A-Za-z]{1,40}|sfd_[0-9A-Za-z]{1,40}|sfs_[0-9a-f]{32})\.[0-9a-z]{1,12}\.[\w-]{43})(?:\/hizli-bakis)?$/

/** A signed preview's page (`/onizleme/<token>`): a draft product, content entry or design. */
export const isPreviewPath = (pathname: string) => pathname.startsWith(`${pathTo("preview")}/`)

/**
 * A turned-on language's storefront page the storefront draws wholly in it
 * (docs/24 C8): its own meta gates it page by page, no blanket header.
 */
const isGatedByPage = ({ locale, key }: LocaleRoute): boolean =>
  key !== null && isSitePage(key) && isDrawnIn(locale, key)

/** The storefront's own pages for a removed and a missing address: the proxy rewrites to them. */
const isFallbackPage = (pathname: string) =>
  pathname === GONE_PAGE_PATH || pathname === NOT_FOUND_PAGE_PATH

/** Where a card provider sends the shopper back (D7): possibly inside its own frame on our page. */
const isPaymentReturn = (pathname: string) =>
  pathname === pathTo("checkoutReturn") || pathname.startsWith(`${pathTo("checkoutReturn")}/`)

/**
 * Before every page (adr/0046 §4): in production one 301 to the shop's
 * canonical host, the backend's files at the root (and the IndexNow key
 * file while the shop announces), one 301 to the normalised address (or
 * straight to where resolve sends that address, or its 410, adr/0059), a
 * nonce'd CSP, the dark shop's 503 (adr/0053: but for its open paths and
 * a bypass cookie), the backend's redirects and 410s with
 * their own codes, 404s reported and answered with the theme's page, a
 * 503 while the backend's rate limit holds the visitor, and `noindex` on an
 * instance search engines must not index (staging; docs/13 §6) or a page
 * seen through a bypass link. A storefront language the shop turned on
 * (`/en/...`, docs/24 B-2) is drawn by the Turkish page's folder, its
 * language in `x-qt-locale`, `noindex` unless it is one of the storefront's own pages
 * drawn wholly in that language, whose meta then gates it (C8).
 */
export async function proxy(request: NextRequest): Promise<Response> {
  const env = storefrontEnv()
  // The address as sent: Next's `nextUrl` drops a trailing slash on its own,
  // which would hide the very form we answer with a 301
  const { pathname, search } = new URL(request.url)
  // Next's own address space, before any 301: nothing there takes a write, and a POST
  // to a build file that is not there would fall to the catch-all page and run the
  // Server Action it carries (adr/0053 Ek 2026-11-15)
  if (pathname.startsWith("/_next/")) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } })
    }
    // A build file's or an image's GET came only for a header the matcher looks at: on to
    // Next, no backend
    if (isNextOwn(pathname)) {
      return NextResponse.next()
    }
  }
  // The backend's refresh signal (adr/0048 Ek 2026-11-03) goes straight to its route: no host
  // 301, no normalising, no maintenance page (the backend follows no redirect), nothing resolved
  if (pathname === REFRESH_PATH) {
    return NextResponse.next()
  }
  // A file's name, asked of no backend: the file, a 404 where none lives, never a page
  if (isFileName(pathname)) {
    return fileResponse(pathname, request.method)
  }
  const visitor = visitorIp(request.headers, env.STOREFRONT_TRUSTED_PROXY_HOPS ?? 0)
  const site = await edgeSite(visitor)

  // Development runs on localhost whatever the shop's host is
  if (env.NODE_ENV === "production") {
    const target = canonicalHostRedirect(
      request.headers.get("host"),
      site.canonicalHost,
      `${pathname}${search}`
    )
    if (target) {
      return NextResponse.redirect(target, 301)
    }
  }

  const key = indexNowFile(pathname, site.indexNowKey)
  if (key) {
    return new Response(key, {
      headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" },
    })
  }

  const file = backendFile(pathname)
  if (file) {
    return backendFileResponse(file, visitor)
  }

  const isPageView = request.method === "GET" || request.method === "HEAD"
  // The languages served under a prefix (none by default: `/en/...` is an unknown address)
  const locales = enabledLocales(site)
  const normalized = normalizedPath(pathname, locales)
  // An unclean old address the backend removed: its 410 below, once the page's frame is set
  let goneUnclean = false
  if (normalized !== null) {
    // One hop (docs/13 §4, adr/0059): an old address the backend sends on (`/eski-yol/`,
    // `/wp-content/uploads/X.JPG`) goes straight to its page, not through its clean form
    // first; one it removed (`/wp-login.php/`, `/Feed/`) answers its 410 at once
    const onward =
      isPageView && resolvesAt(normalized, search, locales)
        ? await resolveForProxy(`${normalized}${search}`, visitor)
        : null
    if (onward?.type === "redirect") {
      return NextResponse.redirect(new URL(onward.location, request.url), onward.status)
    }
    if (onward?.type !== "gone") {
      return NextResponse.redirect(new URL(`${normalized}${search}`, request.url), 301)
    }
    goneUnclean = true
  }

  // A turned-on language's address (docs/24 §3 B-2): the Turkish folder route that draws it, or
  // its 404; never resolved, never a redirect. The checks below look at that route
  const route = localeRouteOf(pathname, locales, (page) => resolvesAt(page, ""))
  // A record's address in that language (C8): its own registry's page, drawn by the catch-all
  const record =
    route?.page === null && isPageView
      ? await localeRecordOf(pathname, search, route.locale, (path) =>
          resolveForProxy(path, visitor, route.locale)
        )
      : null
  if (record?.kind === "redirect") {
    return NextResponse.redirect(new URL(record.location, request.url), record.status)
  }
  const localized = route && record?.kind === "page" ? { ...route, page: record.rest } : route
  const routePath = localized?.page ?? pathname

  const nonce = newNonce()
  const csp = contentSecurityPolicy(nonce, env.NODE_ENV === "development", {
    frameOrigins: paymentFrameOrigins(env),
    framedBySelf: isPaymentReturn(routePath),
    // The theme editor frames its draft (adr/0049); no other page may be framed by the panel
    framedBy: isPreviewPath(routePath) ? panelOrigins(env) : [],
    // The card provider's own pages: iyzico's a form may lead to, and PayTR's
    // framed form, whose "pay" posts to its own origin for the whole window
    formOrigins:
      routePath === pathTo("checkout") || routePath.startsWith(`${pathTo("checkout")}/`)
        ? [...paymentRedirectOrigins(env), ...paymentFrameOrigins(env)]
        : [],
    // The shop's measurement tags (docs/20): their hosts only while connected
    tags: { google: site.tracking.ga4 !== null, meta: site.tracking.meta !== null },
  })
  // The dark shop (adr/0053): pages, Server Actions and route handlers alike
  const gate = await maintenanceGate(request, routePath, site, {
    nonce,
    csp,
    production: env.NODE_ENV === "production",
    visitorIp: visitor,
    locale: localized?.locale,
  })
  if (gate.blocked) {
    return gate.blocked
  }

  const headers = new Headers(request.headers)
  // Never the visitor's own: only a preview address sets the one, a removed or missing page the
  // others, a turned-on language's address the language (the URL decides it, docs/24 K24)
  headers.delete(LAYOUT_PREVIEW_HEADER)
  headers.delete(GONE_HEADER)
  headers.delete(NOT_FOUND_HEADER)
  headers.delete(LOCALE_HEADER)
  const preview = LAYOUT_PREVIEW.exec(routePath)?.[1]
  if (preview) {
    headers.set(LAYOUT_PREVIEW_HEADER, preview)
  }
  if (localized) {
    headers.set(LOCALE_HEADER, localized.locale)
  }
  headers.set("x-nonce", nonce)
  headers.set("content-security-policy", csp)
  // The folder route's address: a prefixed page's language rides in `x-qt-locale`
  headers.set(URL_HEADER, `${routePath}${search}`)

  if (goneUnclean || record?.kind === "gone") {
    return goneResponse(request.url, headers, csp)
  }
  // The backend's rate limit holds this visitor back (a fast crawler): 503, not the 500 a
  // page would fail with (`busy.ts`); asked again after a resolve that just met it
  const limited = () =>
    isPageView && isCataloguePage(pathname, locales) ? rateLimitedFor(visitor) : null
  const waitBefore = limited()
  if (waitBefore !== null) {
    return rateLimitedResponse(waitBefore, request.method === "HEAD", localized?.locale)
  }
  // No page in that language here (none, or a record the index gate keeps closed there, K10):
  // its 404, reported to no Turkish list
  if (localized?.page === null) {
    const missing = notFoundResponse(request.url, headers, csp)
    missing.headers.set("x-robots-tag", "noindex")
    return missing
  }
  // The home page and the storefront's own lists only for an old platform's query (adr/0059)
  if (isPageView && !isFallbackPage(pathname) && resolvesAt(pathname, search, locales)) {
    const resolution = await resolveForProxy(`${pathname}${search}`, visitor)
    if (resolution?.type === "redirect") {
      return NextResponse.redirect(new URL(resolution.location, request.url), resolution.status)
    }
    if (resolution?.type === "gone") {
      // The theme's removed page in the shop's frame, the 410 kept (adr/0046 Ek 2026-11-05)
      return goneResponse(request.url, headers, csp)
    }
    const waitAfter = resolution === null ? limited() : null
    if (waitAfter !== null) {
      return rateLimitedResponse(waitAfter, request.method === "HEAD", localized?.locale)
    }
    // An address nothing lives at: the theme's 404, whole in the first HTML (`lib/seo/gone.ts`).
    // The home page and a list render whatever their query; a prefetch is not a visit
    if (resolution?.type === "not_found" && resolvesAt(pathname, "")) {
      if (!request.headers.has("next-router-prefetch")) {
        reportNotFound(`${pathname}${search}`, request.headers.get("referer"), visitor)
      }
      return notFoundResponse(request.url, headers, csp)
    }
  }

  const response = localized?.page
    ? NextResponse.rewrite(new URL(`${localized.page}${search}`, request.url), {
        request: { headers },
      })
    : NextResponse.next({ request: { headers } })
  response.headers.set("content-security-policy", csp)
  // The visit's first landing (F11.2): kept for its first cart, nothing of the person
  const landingName = env.NODE_ENV === "production" ? `__Host-${LANDING_COOKIE}` : LANDING_COOKIE
  if (
    isPageView &&
    !request.cookies.has(landingName) &&
    !request.headers.has("next-router-prefetch")
  ) {
    const landing = landingOf(new URL(request.url), request.headers.get("referer"))
    const value = landing ? landingCookieValue(landing) : null
    if (value) {
      response.cookies.set(landingName, value, {
        httpOnly: true,
        secure: env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
      })
    }
  }
  // A preview (a draft's signed link, the theme editor's draft) is nobody's search result
  // nor a page to follow links from, whatever its meta says (docs/13 §5)
  if (!site.indexing || isPreviewPath(routePath)) {
    response.headers.set("x-robots-tag", "noindex, nofollow")
  } else if (gate.bypassed || (localized && !isGatedByPage(localized) && record?.kind !== "page")) {
    // The dark shop seen through a bypass link: nobody's search result, never stored. A
    // turned-on language's page the storefront does not draw wholly in it: `noindex` whatever
    // its meta says (docs/24 K10, K22). One it does (C8 `LOCALIZED_PAGE_KINDS`) is gated page
    // by page by its own meta (`localeMetadata`: open, or `noindex,follow`); a record drawn
    // there passed the gate in the backend (a closed one is not found) and its meta says so
    response.headers.set("x-robots-tag", "noindex")
  }
  if (gate.bypassed || isPreviewPath(routePath)) {
    response.headers.set("cache-control", "private, no-store")
  }
  return response
}

/**
 * Next's build files and images skip the proxy, but for a request that may
 * carry a Server Action (`server-action-request-meta.js`: a POST with a
 * `Next-Action` header, or a form's content type): a build file that is
 * not there falls to the catch-all page, which would run it (`/_next/image/x`
 * too, but for the image handler's catching it first; not relied on). A
 * `has` value is a case-sensitive regex while a content type's case is the
 * sender's, so the key alone: a browser's GET of a chunk or an image sends
 * no content type. Literals only: Next reads this object from the source at
 * build time (`extract-const-value.js` warns of an identifier and drops the
 * whole matcher).
 */
export const config = {
  matcher: [
    // Everything but Next's own build files and images: no address skips the proxy only to
    // land on a page, whose Server Actions would run past the maintenance gate. The
    // storefront's files come through too and leave at once (`fileResponse`), asked of no
    // backend; a name only shaped like one (`/favicon.ico`, no such file) is a 404
    "/((?!_next/static/|_next/image(?:$|/)).*)",
    { source: "/_next/:path*", has: [{ type: "header", key: "next-action" }] },
    { source: "/_next/:path*", has: [{ type: "header", key: "content-type" }] },
  ],
} satisfies ProxyConfig
