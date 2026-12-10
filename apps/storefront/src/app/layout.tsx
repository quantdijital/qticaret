import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import type { ReactNode } from "react"
import { AnalyticsScripts } from "@/app/AnalyticsScripts"
import { StyleNonce } from "@/app/StyleNonce"
import { addToCart, changeCartLine } from "@/app/actions/cart"
import { saveCookieChoice } from "@/app/actions/cookies"
import { NO_CART } from "@/lib/analytics/cart-changes"
import { cartSnapshotOf } from "@/lib/analytics/cart-payloads"
import { analyticsTags } from "@/lib/analytics/tags"
import { headerCart } from "@/lib/cart/cart"
import { siteIcons } from "@/lib/seo/icons"
import { TurnstileProvider } from "@qticaret/ui/hooks/use-turnstile"
import { siteSeo, storefrontSettings } from "@/lib/store-api/requests"
import { subscribeNewsletter } from "@/app/actions/newsletter"
import { withCountWord } from "@/lib/i18n"
import { requestT } from "@/lib/i18n/request"
import { RouteLocaleProvider } from "@qticaret/ui/hooks/use-route-locale"
import { LOCALE_FORMATS, localeOf } from "@qticaret/ui/lib/locale"
import { LanguageLinks } from "@/components/languages/LanguageLinks"
import { languageSetupOf } from "@/lib/views/languages"
import { layoutPreviewToken } from "@/lib/views/layout"
import { POPUP_SETUP, popupsOn } from "@/lib/views/popups"
import { quickViewAddress } from "@/lib/views/quick-view"
import { SUGGEST_PATH } from "@/lib/views/search-suggest"
import { shopView } from "@/lib/views/shop"
import { currentTheme } from "@/lib/views/theme-settings"
import { theme, themeFontPreloads, themeSettingsStyle } from "@/theme"
import { ROUTE_DEFAULT_LOCALE, pathTo } from "@qticaret/ui/routes"
// The chosen theme's stylesheet (adr/0057; `next.config.ts` resolves it)
import "@qticaret/storefront-theme-styles"

// Every page is made per request: prices, stock and the cart are live (adr/0046 §2)
export const dynamic = "force-dynamic"

/**
 * Each page sets its own title and robots from the backend's seo object;
 * the frame sets the shop's site icon when it chose one (the store
 * profile), from the same site answer the frame reads (refreshed with
 * it). Without one, or without an answer, `app/icon.svg` stays.
 */
export async function generateMetadata(): Promise<Metadata> {
  let icons: Metadata["icons"] | undefined
  try {
    icons = siteIcons((await siteSeo()).shop)
  } catch {
    icons = undefined
  }
  return { formatDetection: { telephone: false }, ...(icons ? { icons } : {}) }
}

/** The widget's public site key from the frame's answer (cached with it); none: the forms send without. */
async function turnstileSiteKey(): Promise<string | null> {
  try {
    return (await storefrontSettings()).turnstile?.site_key ?? null
  } catch {
    return null
  }
}

export const viewport: Viewport = { width: "device-width", initialScale: 1 }

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The request's language (docs/24 B-3): the words, `lang`, the widget and every link
  const t = await requestT()
  const locale = localeOf(t)
  const lang = LOCALE_FORMATS[locale].lang
  const [shop, settings, requestHeaders, tags, previewToken, siteKey, site] = await Promise.all([
    shopView(),
    currentTheme(),
    headers(),
    analyticsTags(),
    layoutPreviewToken(),
    turnstileSiteKey(),
    siteSeo().catch(() => null),
  ])
  // The shop's theme settings over the theme's own (adr/0053 §B), those the
  // theme takes: one style element with this response's nonce, so the CSP
  // needs no 'unsafe-inline'
  const style = themeSettingsStyle(settings)
  const nonce = requestHeaders.get("x-nonce") ?? undefined
  // A design preview in the panel's frame is the shop's own look, not a visit
  const preview = (requestHeaders.get("x-qt-url") ?? "").startsWith(`${pathTo("preview")}/`)
  const measured = !preview && (tags.ga4 !== null || tags.meta !== null)
  // The cart the header shows (asked once per render), for its "added" and "taken out": only to a
  // browser whose visitor allowed a tag
  const cart = measured ? cartSnapshotOf(await headerCart()) : NO_CART
  // The shop's pop-ups (adr/0080): the browser asks for them only while the shop has them on,
  // never in a design preview; the frame's own answer says so, no call of its own
  const popups = !preview && (await popupsOn().catch(() => false))
  // The languages the shop serves (docs/24 B-6): none, the frame draws as it always did
  const languages = languageSetupOf(site, preview)
  return (
    <html lang={lang}>
      {/* Browser extensions write attributes on <body> before React loads */}
      <body suppressHydrationWarning>
        {/* Bing reads the language here (docs/24 K9, K19); the Turkish page stays as it was */}
        {locale !== ROUTE_DEFAULT_LOCALE && <meta httpEquiv="content-language" content={lang} />}
        {/* The faces the page draws in only (`app/fonts.ts`); React puts these in <head> */}
        {themeFontPreloads(settings).map((href) => (
          <link
            key={href}
            rel="preload"
            href={href}
            as="font"
            type="font/woff2"
            crossOrigin="anonymous"
          />
        ))}
        {style && <style nonce={nonce}>{style}</style>}
        {/* The dialogs' scroll lock writes its own style element: it takes the nonce from here */}
        <StyleNonce nonce={nonce} />
        {/* Before the page: its page view goes first, the page's own events after */}
        <AnalyticsScripts
          ga4={preview ? null : tags.ga4}
          meta={preview ? null : tags.meta}
          adSignals={tags.adSignals}
          amounts={tags.amounts}
          platformDomains={tags.platformDomains ?? []}
          nonce={nonce}
          cart={cart}
        />
        {/* Turnstile's public key for the risky forms (adr/0044 Ek 2026-11-24); the widget loads only when one wants it */}
        <RouteLocaleProvider locale={locale}>
          <TurnstileProvider
            setup={{
              siteKey,
              label: t("turnstile.label"),
              hint: t("turnstile.hint"),
              language: lang,
              // The storefront is always light (owner 2026-11-01)
              theme: "light",
            }}
          >
            <LanguageLinks setup={languages}>
              <theme.Layout
                shop={shop}
                t={withCountWord(settings.listing_page?.count_word, t)}
                saveCookies={saveCookieChoice}
                subscribe={subscribeNewsletter}
                searchSuggest={SUGGEST_PATH}
                changeCartLine={changeCartLine}
                // The cards' quick view dialog (adr/0049 Ek 2026-11-15): only while the shop has it on
                {...(settings.product_card.quick_view
                  ? { quickView: { address: quickViewAddress(previewToken), addToCart } }
                  : {})}
                {...(popups ? { popups: POPUP_SETUP } : {})}
              >
                {children}
              </theme.Layout>
            </LanguageLinks>
          </TurnstileProvider>
        </RouteLocaleProvider>
      </body>
    </html>
  )
}
