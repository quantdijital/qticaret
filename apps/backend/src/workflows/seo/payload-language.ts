import type { MedusaContainer } from "@medusajs/framework/types"
import { storedSummaryText } from "../../lib/catalog/summary"
import { productText } from "../../lib/seo/product-text"
import type { SeoOverrides, SeoSubject } from "../../lib/seo/resolve"
import { storefrontPathIn } from "../../lib/seo/locales"
import { SEO_META_MODULE } from "../../modules/seo-meta"
import { URL_REGISTRY_MODULE } from "../../modules/url-registry"
import type UrlRegistryModuleService from "../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES } from "../catalog/entity-paths"
import type { Row } from "../translations/target"
import { servedTranslations } from "../translations/store-reads"
import { coreTranslations } from "./core-translations"
import { listingItems } from "./payload-sources"

/**
 * A record's `seo` subject in another language (docs/24 §3 C8, K7, K12,
 * K22): built as the Turkish one is (prices, images, offers), its words
 * then taken from the language's rows: Medusa's `translation` for a
 * product's or category's own texts, our language rows for the rest, the
 * language's `seo_meta` row for the shop's own title and description.
 * Nothing Turkish stays: a text the language lacks is left out (a crumb,
 * a brand, a video's title), never filled with Turkish. Prices are the
 * page's market's (D1-5, K12: what the page shows).
 */

type Container = Pick<MedusaContainer, "resolve">

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

/**
 * The language's own SEO fields over the Turkish row's language-free ones
 * (robots, share image): its title, description and image alt from its
 * approved `seo_meta` row, else none (the language's template). A canonical
 * override names a Turkish address, so a page in another language keeps
 * its own (K7).
 */
export async function overridesIn(
  container: Container,
  source: (SeoOverrides & { id?: string | null }) | null,
  locale: string
): Promise<SeoOverrides | null> {
  if (!source) {
    return null
  }
  const rows = source.id
    ? await container
        .resolve<{
          listSeoMetas: (
            filter: Record<string, unknown>,
            config: Record<string, unknown>
          ) => Promise<Row[]>
        }>(SEO_META_MODULE)
        .listSeoMetas({ source_id: source.id, locale, translation_status: "approved" }, { take: 1 })
    : []
  const own = rows[0]
  return {
    seo_title: text(own?.["seo_title"]) || null,
    seo_description: text(own?.["seo_description"]) || null,
    og_image_alt: text(own?.["og_image_alt"]) || null,
    canonical_override: null,
    robots_override: source.robots_override,
  }
}

/** Categories' names and active paths in the language, by id; one lacking either is left out. */
export async function categoriesIn(
  container: Container,
  ids: readonly string[],
  locale: string
): Promise<Map<string, { name: string; path: string }>> {
  if (ids.length === 0) {
    return new Map()
  }
  const [names, entries] = await Promise.all([
    coreTranslations(container, "product_category", ids, locale),
    container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE).listUrlEntries(
      {
        locale,
        entity_type: CATALOG_ENTITY_TYPES.category,
        entity_id: [...ids],
        status: "active",
      },
      { select: ["entity_id", "path"] }
    ),
  ])
  const paths = new Map(entries.map((entry) => [entry.entity_id, entry.path]))
  return new Map(
    ids.flatMap((id) => {
      const name = text(names.get(id)?.["name"])
      const path = paths.get(id)
      return name && path ? [[id, { name, path: storefrontPathIn(locale, path) }] as const] : []
    })
  )
}

/** A trail of categories (root first, by id) in the language: only crumbs it has. */
export async function trailIn(
  container: Container,
  ids: readonly string[],
  locale: string
): Promise<SeoSubject["trail"]> {
  const found = await categoriesIn(container, ids, locale)
  return ids.flatMap((id) => {
    const crumb = found.get(id)
    return crumb ? [crumb] : []
  })
}

export interface ProductSources {
  id: string
  brandId: string | null
  /** The primary category's chain, root first, the category itself last. */
  categoryIds: string[]
  extensionId: string | null
  seo: (SeoOverrides & { id?: string | null }) | null
}

/** A product's subject in the language (its Turkish one built first). */
export async function productInLanguage(
  container: Container,
  subject: SeoSubject,
  sources: ProductSources,
  locale: string
): Promise<SeoSubject> {
  const variantIds = (subject.product?.variants ?? []).map((variant) => variant.id)
  const [own, variants, extension, brand, trail, overrides] = await Promise.all([
    coreTranslations(container, "product", [sources.id], locale),
    coreTranslations(container, "product_variant", variantIds, locale),
    sources.extensionId
      ? servedTranslations(container, "product_extension", [{ id: sources.extensionId }], locale)
      : Promise.resolve(new Map<string, Row>()),
    sources.brandId
      ? servedTranslations(container, "brand", [{ id: sources.brandId }], locale)
      : Promise.resolve(new Map<string, Row>()),
    trailIn(container, sources.categoryIds, locale),
    overridesIn(container, sources.seo, locale),
  ])
  const texts = own.get(sources.id) ?? {}
  const name = text(texts["title"])
  const description = text(texts["description"])
  const summary = storedSummaryText(
    sources.extensionId ? extension.get(sources.extensionId)?.["summary_doc"] : null
  )
  const brandName = sources.brandId ? text(brand.get(sources.brandId)?.["name"]) || null : null
  const category = trail.at(-1)?.name ?? null
  return {
    ...subject,
    name,
    description,
    summary,
    tokens: { kategori: category, marka: brandName },
    overrides,
    image: subject.image ? { ...subject.image, alt: name } : null,
    trail,
    product: subject.product && {
      ...subject.product,
      name,
      description: productText(description, summary),
      brand: brandName,
      variants: subject.product.variants.map((variant) => {
        const own = text(variants.get(variant.id)?.["title"])
        return { ...variant, name: own ? `${name} – ${own}` : name }
      }),
      // Their titles and the trip's program have no language rows yet: left out, not Turkish
      videos: [],
      dated: null,
    },
  }
}

/** A category's subject in the language (its listing's names are the products' there). */
export async function categoryInLanguage(
  container: MedusaContainer,
  subject: SeoSubject,
  sources: { id: string; ancestorIds: string[]; seo: ProductSources["seo"] },
  locale: string
): Promise<SeoSubject> {
  const [own, trail, overrides] = await Promise.all([
    coreTranslations(container, "product_category", [sources.id], locale),
    trailIn(container, sources.ancestorIds, locale),
    overridesIn(container, sources.seo, locale),
  ])
  const texts = own.get(sources.id) ?? {}
  return {
    ...subject,
    name: text(texts["name"]),
    description: text(texts["description"]),
    overrides,
    image: subject.image ? { ...subject.image, alt: text(texts["name"]) } : null,
    trail,
    listing: await listingItems(
      container,
      { entity_type: CATALOG_ENTITY_TYPES.category, entity_id: sources.id },
      locale
    ),
  }
}

/**
 * A blog post's subject in the language: its approved whole row's title,
 * excerpt (else its text's summary) and image alt; its author by name
 * alone (a job title and biography have no language rows yet, and the
 * author's page is not drawn in the language). A content page alike, its
 * row's title and excerpt (its text is its design's, so the row has no
 * summary; without an excerpt the language's own sentence), no trail.
 * Null: no approved row (the index gate, `isOpenRecord`, measured the row
 * whole before this is asked).
 */
export async function postInLanguage(
  container: Container,
  subject: SeoSubject,
  sources: { id: string; seo: ProductSources["seo"] },
  locale: string
): Promise<SeoSubject | null> {
  const kind = subject.kind === "page" ? "page" : "post"
  const [served, overrides] = await Promise.all([
    servedTranslations(container, "content_entry", [{ id: sources.id, kind }], locale),
    overridesIn(container, sources.seo, locale),
  ])
  const row = served.get(sources.id)
  if (!row) {
    return null
  }
  const name = text(row["title"])
  const author = subject.article?.author
  return {
    ...subject,
    name,
    description: text(row["excerpt"]) || (kind === "post" ? text(row["body_summary"]) : ""),
    overrides,
    image: subject.image ? { ...subject.image, alt: text(row["image_alt"]) || name } : null,
    trail: kind === "post" ? [{ name: "Blog", path: storefrontPathIn(locale, "/blog") }] : [],
    article: subject.article && {
      ...subject.article,
      headline: name,
      author: author && typeof author !== "string" ? author.name : (author ?? null),
    },
  }
}
