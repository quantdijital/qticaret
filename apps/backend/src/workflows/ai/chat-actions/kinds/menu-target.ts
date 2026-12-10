import type { MedusaContainer } from "@medusajs/framework/types"
import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { isHttpsUrl } from "../../../../lib/security/https-url"
import { isShopPath } from "../../../../lib/storefront/menus"
import { PLATFORM_SETTINGS_MODULE } from "../../../../modules/platform-settings"
import type { SeoSettings } from "../../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../../modules/platform-settings/service"
import type { MenuLink } from "./menu-ops"

/**
 * Where a `menus.edit` link goes, as the card shows it (PR #701 security
 * review C1): the person sees every link's target, never its wording
 * alone. A record by its kind and name, a storefront page or legal text by
 * its key, a path on the shop as it is, an address in full (its host first
 * when long). An address off the shop's own hosts is "external": the card
 * names its host and the panel asks a second time.
 */

const KIND_WORDS: Readonly<Record<MenuLink["kind"], { tr: string; en: string }>> = {
  category: { tr: "Kategori", en: "Category" },
  collection: { tr: "Koleksiyon", en: "Collection" },
  brand: { tr: "Marka", en: "Brand" },
  product: { tr: "Ürün", en: "Product" },
  page: { tr: "Sayfa", en: "Page" },
  post: { tr: "Yazı", en: "Post" },
  landing: { tr: "Kampanya sayfası", en: "Landing page" },
  legal: { tr: "Yasal metin", en: "Legal text" },
  system: { tr: "Vitrin sayfası", en: "Storefront page" },
  url: { tr: "Adres", en: "Address" },
}

const PATH_WORD = { tr: "Mağaza içi yol", en: "Shop path" } as const
const EXTERNAL_WORD = { tr: "Dış adres", en: "External address" } as const

/** An address longer than this shows its host first as well. */
const LONG_URL = 60

/** An absolute https address's host (lowercase, punycode as `URL` gives it); null for any other. */
export function hostOf(url: string): string | null {
  if (!isHttpsUrl(url)) {
    return null
  }
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

const bare = (host: string) => host.replace(/^www\./, "")

/** Whether an address leaves the shop: an https host none of the shop's own. */
export function isExternal(url: string | null, own: ReadonlySet<string>): boolean {
  if (url === null || isShopPath(url)) {
    return false
  }
  const host = hostOf(url)
  return host === null || !own.has(bare(host))
}

/**
 * Whether the chat may write this address at all: a path on the shop or
 * an absolute https address without credentials. Never `javascript:`,
 * `data:`, `http:`, `//host` or `user@host` (the panel's save refuses them
 * too; refused here first with a plain reason).
 */
export const isAllowedAddress = (url: string): boolean => isShopPath(url) || hostOf(url) !== null

/**
 * The shop's own hosts, `www.` aside: its canonical host (SEO settings).
 * None set: every https address counts as external, the cautious side.
 */
export async function ownHostsOf(container: MedusaContainer): Promise<Set<string>> {
  const own = new Set<string>()
  const seo = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("seo")) as unknown as Pick<SeoSettings, "canonical_host">
  if (seo.canonical_host) {
    own.add(bare(seo.canonical_host.toLowerCase()))
  }
  return own
}

/** The link's target as the card shows it. */
export function targetOf(
  link: Pick<MenuLink, "kind" | "target" | "url" | "name">,
  locale: AssistantLocale,
  own: ReadonlySet<string>
): string {
  if (link.kind === "url") {
    const url = link.url ?? ""
    if (isShopPath(url)) {
      return `${PATH_WORD[locale]}: ${url}`
    }
    const host = hostOf(url)
    const head = isExternal(url, own) ? EXTERNAL_WORD[locale] : KIND_WORDS.url[locale]
    // In full, never cut; a long one names its host first
    return host !== null && url.length > LONG_URL ? `${head}: ${host} · ${url}` : `${head}: ${url}`
  }
  const what = link.name ?? link.target ?? ""
  return `${KIND_WORDS[link.kind][locale]}: ${what}`
}

/** The external hosts among links, each once, in order. */
export const externalHosts = (
  links: readonly Pick<MenuLink, "kind" | "url">[],
  own: ReadonlySet<string>
): string[] => [
  ...new Set(
    links.flatMap((link) =>
      link.kind === "url" && isExternal(link.url, own) ? [hostOf(link.url ?? "") ?? ""] : []
    )
  ),
]
