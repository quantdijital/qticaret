import type { NextConfig } from "next"
import { storefrontThemeName, themeEntries } from "./src/themes/choice"

/**
 * Storefront build settings (adr/0046).
 *
 * - `htmlLimitedBots: /.*\/`: metadata never streams; title, meta, canonical
 *   and robots are in the first HTML's <head> for every user agent (docs/13 §1,
 *   docs/03 F18 "SSR zorunlu").
 * - `output: "standalone"`: the production image (F16) copies one folder.
 * - The workspace packages ship TypeScript source, so Next compiles them.
 * - Security headers that need no per-request value live here (HSTS in
 *   production only); the CSP needs
 *   a nonce and is set in `src/proxy.ts`.
 * - `public/` (the faces) must be copied next to the standalone server in
 *   the image (F16), as `.next/static` is.
 * - The theme is chosen here, once per build (adr/0057): `STOREFRONT_THEME`
 *   names it (unset: `atolye`) and three aliases point at its entries under
 *   `src/themes/`: its pages, its stylesheet and its error page (a client
 *   component, adr/0046 Ek 2026-11-05).
 * - A shop the control plane's local provisioner starts runs its own `next dev`
 *   of this folder (adr/0061 Ek 2026-11-29): `STOREFRONT_DIST_DIR` and
 *   `STOREFRONT_TSCONFIG` give it its own output and tsconfig (in the shop's
 *   folder), so it never meets the main dev server's lock nor rewrites the
 *   tracked tsconfig. Unset everywhere else.
 */
const THEME = themeEntries(storefrontThemeName(process.env["STOREFRONT_THEME"]))

const SECURITY_HEADERS = [
  // docs/runbooks/kenar-ve-pentest.md: HSTS comes from the application, a
  // year, in production only. Not `includeSubDomains`: the storefront lives
  // on the shop's own domain, whose other hosts are the shop's business
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
    : []),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
]

/**
 * The system pages these rules name, in every language of the route map
 * (`@qticaret/ui/routes`; a prefixed one's are what the proxy serves,
 * docs/24 B-2). Written out: Next loads this file before the workspace's
 * TypeScript is compiled. `next-config-headers.spec.ts` holds every row
 * equal to the route map, so a language added there fails it until its
 * row is here.
 */
const SYSTEM_PATHS = [
  {
    preview: "/onizleme",
    tokenLinks: ["/abonelik", "/stok-bildirimi", "/bakim", "/ode", "/hesap/sifre-yenile"],
    paymentReturn: "/odeme/sonuc",
  },
  {
    preview: "/en/preview",
    tokenLinks: [
      "/en/subscription",
      "/en/stock-alert",
      "/en/maintenance",
      "/en/pay",
      "/en/account/reset",
    ],
    paymentReturn: "/en/checkout/return",
  },
] as const

// Every page but a preview's: `onizleme/`, `en/preview/`. These rules match a prefixed
// address whether or not the shop turned its language on (this file cannot read the
// setting). Harmless while it is off (PR #520 review, docs/24 B-6): the proxy then draws
// `/en/...` as a 404 whose CSP, decided on the same `routePath` as everything else, says
// `frame-ancestors 'none'`, which a browser obeys over a missing or SAMEORIGIN
// X-Frame-Options; `proxy.spec.ts` holds that CSP for both addresses.
const NOT_PREVIEW = SYSTEM_PATHS.map(({ preview }) => `${preview.slice(1)}/`).join("|")

/** A served image file's own CSP (an SVG opened as a document): nothing but its inline styles. */
const IMAGE_FILE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"

// Development only, and a plain folder of this app's: a production build never moves its output
const ownPath = (name: string): string | undefined => {
  const value = process.env[name]?.trim()
  return process.env.NODE_ENV !== "production" &&
    value &&
    !value.startsWith("/") &&
    !value.split("/").includes("..")
    ? value
    : undefined
}
const OWN_DIST_DIR = ownPath("STOREFRONT_DIST_DIR")
const OWN_TSCONFIG = ownPath("STOREFRONT_TSCONFIG")

const config: NextConfig = {
  ...(OWN_DIST_DIR ? { distDir: OWN_DIST_DIR } : {}),
  ...(OWN_TSCONFIG ? { typescript: { tsconfigPath: OWN_TSCONFIG } } : {}),
  htmlLimitedBots: /.*/,
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ["@qticaret/types", "@qticaret/ui", "@qticaret/theme-atolye"],
  turbopack: {
    resolveAlias: {
      "@qticaret/storefront-theme": THEME.pages,
      "@qticaret/storefront-theme-styles": THEME.styles,
      "@qticaret/storefront-theme-error": THEME.error,
    },
  },
  // Product images come as ready-made derivatives (adr/0016); Next does not
  // re-encode them
  images: { unoptimized: true },
  // A review's photos come through its form's action (adr/0037 §4 Ek
  // 2026-11-04): up to three, together at most this; the backend checks
  // each by its bytes. Every other action's body stays small by its schema.
  // Turbopack's dev file-system cache is off: on 16.4 a restored cache makes
  // the client entry's first HMR event a `restart`, so every page load
  // reloads itself in a loop (vercel/next.js#100267). Turn it back on once
  // that issue is fixed upstream
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
    turbopackFileSystemCacheForDev: false,
  },
  // docs/13 §2.2: no trailing slash; the proxy answers with a single 301
  skipTrailingSlashRedirect: true,
  headers: () =>
    Promise.resolve([
      { source: `/:path((?!${NOT_PREVIEW}).*)`, headers: SECURITY_HEADERS },
      // The theme editor frames a preview page (adr/0049): its CSP's
      // frame-ancestors names the panel, which X-Frame-Options cannot
      ...SYSTEM_PATHS.map(({ preview }) => ({
        source: `${preview}/:path*`,
        // The link is a key: no page it loads learns it from the Referer
        headers: [
          ...SECURITY_HEADERS.filter(
            (header) => header.key !== "X-Frame-Options" && header.key !== "Referrer-Policy"
          ),
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
      // A message's token link (adr/0038 Ek 2026-11-02), the maintenance
      // bypass link (adr/0053), a payment link (adr/0051) and a password reset link: no page it
      // loads learns the token from the Referer (this rule comes after the first)
      ...SYSTEM_PATHS.flatMap(({ tokenLinks }) => tokenLinks).map((path) => ({
        source: `${path}/:path*`,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
      // A card provider may load its return address inside its form, framed
      // on our checkout (D7): those pages may be framed by our own pages
      ...SYSTEM_PATHS.map(({ paymentReturn }) => ({
        source: `${paymentReturn}/:path*`,
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      })),
      // The self-hosted faces (`app/fonts.css`): a content hash in each name,
      // so a file never changes under its address and is kept a year
      // (`public/` files are otherwise served with `max-age=0`)
      {
        source: "/fonts/:file",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      // The providers' marks and the app's icon may be SVG: opened on their own
      // they run nothing and load nothing (an `<img>` of them is unaffected)
      ...["/marks/:file", "/icon.svg"].map((source) => ({
        source,
        headers: [{ key: "Content-Security-Policy", value: IMAGE_FILE_CSP }],
      })),
    ]),
}

export default config
