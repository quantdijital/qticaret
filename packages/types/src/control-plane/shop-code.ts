/**
 * The shop code (adr/0091, addendum 2026-12-02 §5): the control plane's
 * `slug`. The operator picks it when the shop is made and it never changes;
 * the shop's panel answers on `<code>.<platform>`, its fallback storefront
 * on `<code>.<storefront domain>` (or `<code>-vitrin.<platform>` while no
 * storefront domain is set), and its database is named after it (adr/0061
 * §6.3). One source for the control plane and its panel.
 *
 * Form: 3 to 30 lower-case ASCII letters, digits and single hyphens,
 * starting with a letter, not ending in a hyphen; no Turkish letters, no
 * punycode.
 */
export const SHOP_CODE_PATTERN = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,29}$/

/**
 * The ending of a fallback storefront's host under the platform's domain
 * (`<code>-vitrin.<platform>`). No code may end in it, so a shop's panel
 * never lands on another shop's storefront name; it stays refused once a
 * storefront domain is set.
 */
export const STOREFRONT_FALLBACK_SUFFIX = "-vitrin"

/**
 * Names the platform itself answers on, or that read as the platform or as
 * a sign-in, a payment or support page. Kept sorted; it may grow. Before a
 * name is added here, check that no shop already has it as its code (the
 * new platform host would take that shop's panel address): adding it does
 * not move the shop.
 */
export const RESERVED_SHOP_CODES: ReadonlySet<string> = new Set([
  "aapanel",
  "about",
  "account",
  "admin",
  "api",
  "app",
  "assets",
  "auth",
  "autoconfig",
  "autodiscover",
  "bayi",
  "billing",
  "blog",
  "cdn",
  "checkout",
  "control",
  "control-plane",
  "cp",
  "cpanel",
  "dashboard",
  "destek",
  "dev",
  "direct",
  "docs",
  "dosya",
  // Cloudflare for SaaS's fallback origin (adr/0061 Ek 2026-12-11): own domains CNAME to it
  "edge",
  "email",
  "fatura",
  "files",
  "ftp",
  "giris",
  "git",
  "guvenlik",
  "help",
  "hesabim",
  "hesap",
  "id",
  "imap",
  "img",
  "internal",
  "kampanya",
  "kurumsal",
  "localhost",
  "login",
  "m",
  "magaza",
  "mail",
  "media",
  "mta-sts",
  "musteri",
  "ns1",
  "ns2",
  "ns3",
  "ns4",
  "oauth",
  "odeme",
  "origin",
  "panel",
  "partner",
  "pay",
  "platform",
  "pop",
  "pop3",
  "postgres",
  "qticaret",
  "quant",
  "quantdijital",
  "quantticaret",
  "redis",
  "root",
  "secure",
  "security",
  "sepet",
  "shop",
  "smtp",
  "smtp-relay",
  "sso",
  "staging",
  "static",
  "status",
  "store",
  "support",
  "system",
  "tenant",
  "test",
  "ticaret",
  "ust-panel",
  "vitrin",
  "vpn",
  "webmail",
  "whm",
  "wpad",
  "ws",
  "www",
  "www2",
  "yardim",
  "yonetim",
])

/** The control plane's error codes for a code that cannot be used (kept from the slug's). */
export type ShopCodeProblem = "cp.slug_invalid" | "cp.slug_reserved"

/** Why a code cannot be used, or null when it can (taken or not is the database's to say). */
export function shopCodeProblem(code: string): ShopCodeProblem | null {
  if (!SHOP_CODE_PATTERN.test(code)) {
    return "cp.slug_invalid"
  }
  return RESERVED_SHOP_CODES.has(code) || code.endsWith(STOREFRONT_FALLBACK_SUFFIX)
    ? "cp.slug_reserved"
    : null
}

/**
 * The form two codes are compared in for the look-alike warning (addendum
 * §4.2): hyphens dropped, `0` read as `o`, `1` as `l`. Two different codes
 * with the same form may be mistaken for each other (`my-larte`, `mylarte`,
 * `myl4rte` not); the operator is warned, never stopped. The control
 * plane's database query mirrors it (`translate(replace(slug, '-', ''),
 * '01', 'ol')`).
 */
export const shopCodeLookalikeKey = (code: string): string =>
  code.replace(/-/g, "").replace(/0/g, "o").replace(/1/g, "l")

const TURKISH: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" }

/** A code suggested from a shop's name (`Bıçak Atölyesi` → `bicak-atolyesi`); only a suggestion. */
export function shopCodeFromName(name: string): string {
  return name
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (letter) => TURKISH[letter] ?? letter)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[0-9-]+/, "")
    .slice(0, 30)
    .replace(/-+$/, "")
}
