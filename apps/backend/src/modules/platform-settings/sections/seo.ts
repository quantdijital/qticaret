import { z } from "@medusajs/framework/zod"
import { SEO_TEMPLATE_TOKENS, checkTemplate } from "../../../lib/seo"
import { STOREFRONT_LOCALES } from "../../../lib/seo/locales"
import { LOCALE_ROOTS } from "../../../lib/seo/paths"
import { FACET_TOKEN } from "../../../lib/seo/robots"
import { ROBOTS_SYSTEM_PATHS, disallowLinesOf } from "../../../lib/seo/robots-locales"
import { defineSection, isCleanText } from "./define"

// Lower-case DNS name with at least one dot; internationalised names as punycode
const HOSTNAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/
// robots.txt lines: a known directive, a comment or nothing (docs/13 §6); or the
// facet lines' place, written exactly as robots.txt generation looks for it
const ROBOTS_LINE = /^(?:|#.*|(?:user-agent|allow|disallow|sitemap|crawl-delay)[ \t]*:.*)$/i
const isRobotsLine = (line: string) => line.trim() === FACET_TOKEN || ROBOTS_LINE.test(line)
const MAX_ROBOTS_BYTES = 8 * 1024
const MAX_ROBOTS_LINES = 500

const urlStyle = z.enum(["prefixed", "flat"])
// Categories also take the tree without the prefix (adr/0017 Ek 2026-11-23)
const categoryUrlStyle = z.enum(["prefixed", "nested", "flat"])
const cleanText = { message: "platform_settings.text_invalid" }
const template = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((text) => isCleanText(text), cleanText)

// `{sitemap_url}` is filled in when robots.txt is generated (F3.6); `{facet_disallow}`
// becomes a line per listing filter, sort and price parameter (F3.17)
// Each system page exactly, below it and with a query (`robots-locales.ts`)
const SYSTEM_DISALLOW = (ROBOTS_SYSTEM_PATHS["tr"] ?? []).flatMap(disallowLinesOf)

// The storefront's languages besides Turkish a shop may turn on, and the x-default target's choices
const prefixedLocale = z.enum(LOCALE_ROOTS as [string, ...string[]])
const storefrontLocale = z.enum(STOREFRONT_LOCALES as [string, ...string[]])

export const DEFAULT_ROBOTS_TXT = [
  "User-agent: *",
  ...SYSTEM_DISALLOW,
  "{facet_disallow}",
  "",
  "Sitemap: {sitemap_url}",
].join("\n")

function isRobotsTxt(text: string): boolean {
  const lines = text.split(/\r?\n/)
  return (
    Buffer.byteLength(text) <= MAX_ROBOTS_BYTES &&
    lines.length <= MAX_ROBOTS_LINES &&
    lines.every((line) => isRobotsLine(line) && isCleanText(line, true))
  )
}

type TemplateEntity = keyof typeof SEO_TEMPLATE_TOKENS
type UrlStyle = "prefixed" | "flat"
type CategoryUrlStyle = UrlStyle | "nested"

export interface SeoSettings {
  /** Lower-case host the storefront's canonical URLs use; null until a domain is set. */
  canonical_host: string | null
  /**
   * docs/13 §2: `/urun/{slug}` (prefixed) or `/{slug}` (flat); a category
   * also `/{ata-slug'ları}/{slug}` (nested, adr/0017 Ek 2026-11-23).
   */
  url_style: { product: UrlStyle; category: CategoryUrlStyle; brand: UrlStyle }
  title_templates: {
    product: string
    category: string
    brand: string
    page: string
    post: string
    landing: string
  }
  description_templates: { product: string }
  robots_txt: string
  ai_crawler_preset: "ai_search_visible" | "block_training" | "none"
  /** The share image of a page without its own (F12.10): one of the shop's media library. */
  default_og_image: string | null
  /** The home page's title and description (F18, adr/0046); null: the shop's name, no description. */
  home: { title: string | null; description: string | null }
  /**
   * The storefront languages the shop turned on besides Turkish (docs/24 §6
   * "İngilizce vitrin"): their `/en/...` pages are served (B-2, through
   * `/store/seo/site`), robots.txt keeps their system pages out, and
   * hreflang may name them once they are indexed (`lib/seo/hreflang.ts`).
   * None by default; the panel turns each on (Ayarlar › SEO › Adresler, B-6).
   * Never the default language: the list takes the prefixed ones only.
   */
  storefront_locales: string[]
  /**
   * docs/24 §5 row 7 "x-default hedefi": the language `x-default` points at;
   * null is automatic, the first turned-on language (English).
   */
  hreflang_x_default: string | null
  /**
   * docs/24 §5 row 1 "Dil öneri bandı": the storefront may offer a visitor
   * whose browser asks for another turned-on language a closable band
   * linking there (client side only, never a redirect). On by default.
   */
  language_banner: boolean
}

/**
 * SEO settings (F2.3, docs/13): canonical host, URL style, title and
 * description templates, robots, the shop's share image (F12.10).
 */
export const seoSection = defineSection<SeoSettings>(
  "seo",
  {
    canonical_host: z
      .string()
      .trim()
      .toLowerCase()
      .regex(HOSTNAME, { message: "platform_settings.host_invalid" })
      .nullable(),
    url_style: z
      .object({ product: urlStyle, category: categoryUrlStyle, brand: urlStyle })
      .strict(),
    title_templates: z
      .object({
        product: template,
        category: template,
        brand: template,
        page: template,
        post: template,
        landing: template,
      })
      .strict(),
    description_templates: z
      .object({
        product: z
          .string()
          .trim()
          .min(1)
          .max(300)
          .refine((text) => isCleanText(text), cleanText),
      })
      .strict(),
    robots_txt: z.string().refine(isRobotsTxt, { message: "platform_settings.robots_invalid" }),
    ai_crawler_preset: z.enum(["ai_search_visible", "block_training", "none"]),
    // Checked against the media library when saved (update-platform-settings)
    default_og_image: z
      .string()
      .trim()
      .max(2048)
      .regex(/^https?:\/\/\S+$/i, { message: "platform_settings.url_invalid" })
      .nullable(),
    home: z
      .object({
        title: z
          .string()
          .trim()
          .min(1)
          .max(150)
          .refine((text) => isCleanText(text), cleanText)
          .nullable(),
        description: z
          .string()
          .trim()
          .min(1)
          .max(320)
          .refine((text) => isCleanText(text), cleanText)
          .nullable(),
      })
      .strict(),
    storefront_locales: z
      .array(prefixedLocale)
      .max(LOCALE_ROOTS.length)
      .refine((list) => new Set(list).size === list.length, {
        message: "platform_settings.invalid",
      }),
    hreflang_x_default: storefrontLocale.nullable(),
    language_banner: z.boolean(),
  },
  {
    canonical_host: null,
    url_style: { product: "prefixed", category: "prefixed", brand: "prefixed" },
    // docs/13 §3
    title_templates: {
      product: "{ürün_adı} | {marka} | {mağaza}",
      category: "{kategori} Modelleri ve Fiyatları | {mağaza}",
      brand: "{marka} Ürünleri | {mağaza}",
      page: "{başlık} | {mağaza}",
      post: "{başlık} | {mağaza}",
      landing: "{başlık} | {mağaza}",
    },
    description_templates: { product: "{kısa_açıklama}. {fiyat_cümlesi} {kargo_cümlesi}" },
    robots_txt: DEFAULT_ROBOTS_TXT,
    ai_crawler_preset: "ai_search_visible",
    default_og_image: null,
    home: { title: null, description: null },
    storefront_locales: [],
    hreflang_x_default: null,
    language_banner: true,
  },
  (values, ctx) => {
    const templates: [string, TemplateEntity, string][] = [
      ...(Object.entries(values.title_templates) as [TemplateEntity, string][]).map(
        ([entity, text]): [string, TemplateEntity, string] => [
          `title_templates.${entity}`,
          entity,
          text,
        ]
      ),
      ["description_templates.product", "product", values.description_templates.product],
    ]
    for (const [field, entity, text] of templates) {
      const { unknownTokens, isMalformed } = checkTemplate(text, SEO_TEMPLATE_TOKENS[entity])
      if (isMalformed || unknownTokens.length > 0) {
        ctx.addIssue({ code: "custom", message: "seo.template_invalid", path: field.split(".") })
      }
    }
  }
)
