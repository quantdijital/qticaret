import {
  articleJsonLd,
  breadcrumbJsonLd,
  datedJsonLd,
  listingJsonLd,
  productJsonLd,
  profilePageJsonLd,
} from "./jsonld"
import type { ArticleFacts, JsonLd, PersonFacts, ProductFacts } from "./jsonld"
import { pageHreflang } from "./hreflang"
import type { HreflangLink } from "./hreflang"
import { CATALOG_LOCALE } from "./locales"
import { listingDescription } from "./listing-description"
import { renderTemplate, withoutRepeatedParts } from "./template"
import { DESCRIPTION_EXCERPT, excerpt } from "./text"

/**
 * The `seo` object the Store API gives a page (docs/13 §1, adr/0015): the
 * storefront prints it as it is and writes no SEO logic of its own. Pure:
 * the caller loads the record, its overrides and the shop's settings.
 */

export type RobotsValue = "index,follow" | "noindex,follow" | "noindex,nofollow"
export type SeoPageKind =
  | "product"
  | "category"
  | "collection"
  | "brand"
  | "page"
  | "post"
  | "landing"
  | "post_category"
  | "post_tag"
  | "post_author"
  | "sale"

export interface SeoPayload {
  title: string
  description: string
  /** Absolute, on the shop's canonical host; null until a host is set (the storefront uses its own). */
  canonical: string | null
  robots: RobotsValue
  openGraph: {
    title: string
    description: string
    image: string | null
    imageAlt: string | null
    type: "product" | "article" | "website"
    url: string | null
    siteName: string
  }
  twitter: {
    card: "summary_large_image" | "summary"
    title: string
    description: string
    image: string | null
  }
  /** From the root down to the page itself; URLs absolute when the host is set. */
  breadcrumbs: { name: string; url: string }[]
  /** Structured data blocks (F3.12); none until the canonical host is set (they need absolute URLs). */
  jsonLd: JsonLd[]
  /** The page's language versions, itself and `x-default` included; none on a one-language shop (`hreflang.ts`). */
  hreflang: HreflangLink[]
}

export interface SeoOverrides {
  seo_title: string | null
  seo_description: string | null
  canonical_override: string | null
  robots_override: "index_follow" | "noindex_follow" | "noindex_nofollow" | null
  og_image_alt: string | null
}

export interface SeoSubject {
  kind: SeoPageKind
  /** The page's active path (`/urun/keten-gomlek`). */
  path: string
  name: string
  /** Plain text: the product's or category's description. */
  description: string
  /** Template values the caller found (kategori, marka, fiyat_cümlesi…); the name and shop are added. */
  tokens: Readonly<Record<string, string | null>>
  overrides: SeoOverrides | null
  /** The chosen share image (an override file, else the main image), if any. */
  image: { url: string; alt: string | null } | null
  /** Ancestors, root first (a product's primary category chain); the page is added last. */
  trail: { name: string; path: string }[]
  /** A product page's facts for its structured data (F3.12). */
  product?: ProductFacts | undefined
  /** A listing page's first products, for its `ItemList`. */
  listing?: { name: string; path: string }[] | undefined
  /** A content page's or blog post's facts (F3.16); the description and publisher are filled in. */
  article?: Omit<ArticleFacts, "description" | "publisher"> | undefined
  /** A blog author's page (adr/0060): the person, their page's URL filled in. */
  profile?: { person: PersonFacts; dateModified: string | null } | undefined
  /** A product's short description as plain text (adr/0055 Ek 2026-11-06): the meta's first fallback. */
  summary?: string | undefined
  /** The page's language (Turkish when left out) and its active registry path in each language. */
  locale?: string | undefined
  alternates?: Readonly<Record<string, string>> | undefined
}

export interface SeoShop {
  name: string
  canonicalHost: string | null
  /** False on an instance search engines must not index (staging): every page says noindex. */
  indexing: boolean
  titleTemplates: {
    product: string
    category: string
    brand: string
    page: string
    post: string
    landing: string
  }
  descriptionTemplates: { product: string }
  /** The languages hreflang may name besides Turkish (`hreflangLocales`) and the x-default setting. */
  locales?: readonly string[]
  xDefault?: string | null
}

export {
  DESCRIPTION_EXCERPT,
  SHORT_EXCERPT,
  excerpt,
  plainText,
  priceSentence,
  shippingSentence,
} from "./text"

const ROBOTS: Record<NonNullable<SeoOverrides["robots_override"]>, RobotsValue> = {
  index_follow: "index,follow",
  noindex_follow: "noindex,follow",
  noindex_nofollow: "noindex,nofollow",
}

function absolute(host: string | null, path: string): string | null {
  return host ? new URL(path, `https://${host}`).href : null
}

// A page's own name fills its kind's token; a collection uses the category template
const NAME_TOKEN: Record<SeoPageKind, string> = {
  product: "ürün_adı",
  category: "kategori",
  collection: "kategori",
  brand: "marka",
  page: "başlık",
  post: "başlık",
  landing: "başlık",
  post_category: "başlık",
  post_tag: "başlık",
  post_author: "başlık",
  sale: "başlık",
}

// The sale page (`/kampanyalar`) has no template of the shop's: its name and the shop's
const SALE_TITLE = "{başlık} | {mağaza}"

// A blog archive (adr/0019 ek 2026-11-03) and an author's page (adr/0060) are titled as a
// post is, the name in the post's place
const OWN_TEMPLATE: Record<Exclude<SeoPageKind, "sale">, keyof SeoShop["titleTemplates"]> = {
  product: "product",
  category: "category",
  collection: "category",
  brand: "brand",
  page: "page",
  post: "post",
  landing: "landing",
  post_category: "post",
  post_tag: "post",
  post_author: "post",
}

/**
 * Another language's titles (docs/24 K22): the shop's templates are its
 * Turkish (fixed words like "Modelleri ve Fiyatları"), so a page in
 * another language takes these, names only; its own `seo_title` still wins.
 */
const LANGUAGE_TITLE_TEMPLATES: SeoShop["titleTemplates"] = {
  product: "{ürün_adı} | {marka} | {mağaza}",
  category: "{kategori} | {mağaza}",
  brand: "{marka} | {mağaza}",
  page: "{başlık} | {mağaza}",
  post: "{başlık} | {mağaza}",
  landing: "{başlık} | {mağaza}",
}

function templateOf(kind: SeoPageKind, shop: SeoShop, locale: string): string {
  if (locale !== CATALOG_LOCALE && kind !== "sale") {
    return LANGUAGE_TITLE_TEMPLATES[OWN_TEMPLATE[kind]]
  }
  return kind === "sale" ? SALE_TITLE : shop.titleTemplates[OWN_TEMPLATE[kind]]
}

// The shop's name once (docs/13 §3): a brand named as the shop, a record whose name or own
// title already ends with it, an author named as the shop (docs/21 2026-11-06, 7)
function titleOf(subject: SeoSubject, shop: SeoShop): string {
  const own = subject.overrides?.seo_title
  if (own) {
    return withoutRepeatedParts(own)
  }
  const values = { ...subject.tokens, [NAME_TOKEN[subject.kind]]: subject.name, mağaza: shop.name }
  return withoutRepeatedParts(
    renderTemplate(templateOf(subject.kind, shop, subject.locale ?? CATALOG_LOCALE), values) ||
      subject.name
  )
}

function descriptionOf(subject: SeoSubject, shop: SeoShop): string {
  const own = subject.overrides?.seo_description
  if (own) {
    return own
  }
  if (subject.kind === "product" && (subject.locale ?? CATALOG_LOCALE) === CATALOG_LOCALE) {
    const filled = renderTemplate(shop.descriptionTemplates.product, {
      ...subject.tokens,
      ürün_adı: subject.name,
      mağaza: shop.name,
    })
    if (filled) {
      return filled
    }
  }
  // A listing without text of its own still describes itself (docs/21 §8)
  const text =
    excerpt(subject.summary ?? "", DESCRIPTION_EXCERPT) ||
    excerpt(subject.description, DESCRIPTION_EXCERPT)
  return (
    text ||
    excerpt(
      listingDescription(subject.kind, subject.name, shop.name, subject.locale),
      DESCRIPTION_EXCERPT
    )
  )
}

/** Builds the page's `seo` object from its record, overrides and the shop's settings. */
export function resolveSeoPayload(subject: SeoSubject, shop: SeoShop): SeoPayload {
  const title = titleOf(subject, shop)
  const description = descriptionOf(subject, shop)
  const canonical = absolute(
    shop.canonicalHost,
    subject.overrides?.canonical_override ?? subject.path
  )
  const robotsOverride = subject.overrides?.robots_override
  const locale = subject.locale ?? CATALOG_LOCALE
  // docs/24 C8: a page in another language the index gate left closed (no gated path of its own)
  const closed = locale !== CATALOG_LOCALE && !Object.hasOwn(subject.alternates ?? {}, locale)
  const robots: RobotsValue = !shop.indexing
    ? "noindex,nofollow"
    : closed
      ? "noindex,follow"
      : robotsOverride
        ? ROBOTS[robotsOverride]
        : "index,follow"
  const image = subject.image
  const url = (path: string) => absolute(shop.canonicalHost, path) ?? path
  const breadcrumbs = [...subject.trail, { name: subject.name, path: subject.path }].map(
    (crumb) => ({ name: crumb.name, url: url(crumb.path) })
  )
  return {
    title,
    description,
    canonical,
    robots,
    openGraph: {
      title,
      description,
      image: image?.url ?? null,
      imageAlt: image ? (subject.overrides?.og_image_alt ?? image.alt ?? subject.name) : null,
      type:
        subject.kind === "product" ? "product" : subject.kind === "post" ? "article" : "website",
      url: canonical,
      siteName: shop.name,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      image: image?.url ?? null,
    },
    breadcrumbs,
    jsonLd: canonical
      ? structuredData(subject, { description, canonical, breadcrumbs, url, shop: shop.name })
      : [],
    hreflang: pageHreflang(
      {
        locale,
        paths: subject.alternates ?? {},
        locales: shop.locales ?? [],
        xDefault: shop.xDefault ?? null,
        host: shop.canonicalHost,
      },
      canonical,
      robots
    ),
  }
}

interface PageFacts {
  description: string
  canonical: string
  breadcrumbs: SeoPayload["breadcrumbs"]
  url: (path: string) => string
  shop: string
}

function structuredData(
  subject: SeoSubject,
  { description, canonical, breadcrumbs, url, shop }: PageFacts
): JsonLd[] {
  // A post's author's page is a path until the host is known (adr/0060)
  const author = subject.article?.author
  const person =
    author && typeof author !== "string" && author.url
      ? { ...author, url: url(author.url) }
      : author
  const page = subject.product
    ? productJsonLd(subject.product, canonical, description)
    : subject.article
      ? articleJsonLd(
          { ...subject.article, author: person ?? null, description, publisher: shop },
          canonical
        )
      : subject.profile
        ? profilePageJsonLd({ ...subject.profile, name: subject.name, description }, canonical)
        : subject.listing
          ? listingJsonLd(
              {
                name: subject.name,
                description,
                items: subject.listing.map((item) => ({ name: item.name, url: url(item.path) })),
              },
              canonical
            )
          : null
  // adr/0076 §10: a dated product's trip or events beside its `Product`
  const dated = subject.product?.dated
    ? datedJsonLd(subject.product.dated, {
        name: subject.product.name,
        description,
        images: subject.product.images,
        url: canonical,
        shop,
      })
    : []
  return [page, ...dated, breadcrumbJsonLd(breadcrumbs)].filter(
    (block): block is JsonLd => block !== null
  )
}
