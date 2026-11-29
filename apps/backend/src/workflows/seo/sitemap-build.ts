import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { hreflangSet } from "../../lib/seo/hreflang"
import { storefrontPathIn } from "../../lib/seo/locales"
import { sitemapIndex, urlsetFiles } from "../../lib/seo/sitemap"
import type { SitemapEntry, SitemapFile } from "../../lib/seo/sitemap"
import { URL_REGISTRY_MODULE } from "../../modules/url-registry"
import type UrlRegistryModuleService from "../../modules/url-registry/service"
import { CONTENT_MODULE } from "../../modules/content"
import type ContentModuleService from "../../modules/content/service"
import { PRODUCT_REVIEWS_MODULE } from "../../modules/product-reviews"
import type ProductReviewsModuleService from "../../modules/product-reviews/service"
import { CATALOG_LOCALE } from "../catalog/entity-paths"
import { shopOf } from "./payload-sources"
import { SALE_PATH } from "../../lib/seo/url-patterns"
import { isAnythingOnSale } from "../pricing/sale-products"
import { blogSitemapPaths } from "./sitemap-terms"
import { PAGE, filtersOf, kept, kindsOn } from "./sitemap-kinds"
import type { KindSpec, Row } from "./sitemap-kinds"

/**
 * The sitemap (docs/13 §6): the kinds of page `sitemap-kinds.ts` lists, a
 * file set per language the shop's pages are indexed in (docs/24 K20),
 * each URL with its versions in the other languages (K8).
 */

/** The languages the sitemap lists, Turkish first, and how a URL names its versions. */
interface Languages {
  host: string
  /** Besides Turkish (`SeoShop.locales`); none: Turkish only, as before languages. */
  locales: readonly string[]
  xDefault: string | null
}

/** A kind's files in a language: Turkish's as they always were, another's under its code. */
const kindIn = (kind: string, locale: string): string =>
  locale === CATALOG_LOCALE ? kind : `${kind}-${locale}`

/**
 * A kind's entries in each language listed: a record in every language it
 * has an active path in, each naming its versions in the others; a
 * Turkish-only shop's are exactly the Turkish entries.
 */
async function entriesOf(
  container: MedusaContainer,
  spec: KindSpec,
  origin: string,
  languages: Languages
): Promise<Map<string, SitemapEntry[]>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  const listedIn = [CATALOG_LOCALE, ...languages.locales]
  const fields = [
    "id",
    ...(spec.changed ?? ["updated_at"]),
    "seo_meta.robots_override",
    "seo_meta.canonical_override",
    ...(spec.images ? ["images.url"] : []),
    ...(spec.fields ?? []),
  ]
  const lastmod = (row: Row): Date | null => {
    const value = spec.changed
      ? spec.changed.map((field) => row[field]).find(Boolean)
      : row.updated_at
    return value ? new Date(value) : null
  }
  const entries = new Map<string, SitemapEntry[]>(listedIn.map((locale) => [locale, []]))
  const filters = await filtersOf(container, spec)
  for (let skip = 0; ; skip += PAGE) {
    const { data } = await query.graph({
      entity: spec.entity,
      fields,
      filters,
      pagination: { skip, take: PAGE, order: { id: "ASC" } },
    })
    const rows = (data as Row[]).filter((row) => kept(spec, row))
    const paths = new Map<string, Record<string, string>>()
    const found =
      rows.length > 0
        ? await registry.listUrlEntries(
            {
              locale: listedIn.length === 1 ? CATALOG_LOCALE : listedIn,
              entity_type: spec.type,
              entity_id: rows.map((row) => row.id),
              status: "active",
            },
            { select: ["entity_id", "path", "locale"] }
          )
        : []
    for (const entry of found) {
      paths.set(entry.entity_id, {
        ...paths.get(entry.entity_id),
        [entry.locale]: entry.path,
      })
    }
    for (const row of rows) {
      const own = paths.get(row.id) ?? {}
      for (const locale of listedIn) {
        const path = own[locale]
        if (!path) {
          continue
        }
        const alternates = hreflangSet({ locale, paths: own, ...languages })
        entries.get(locale)?.push({
          loc: new URL(storefrontPathIn(locale, path), origin).href,
          lastmod: lastmod(row),
          images: (row.images ?? []).flatMap((image) => (image ? [image.url] : [])),
          ...(alternates.length > 0 ? { alternates } : {}),
        })
      }
    }
    if (data.length < PAGE) {
      return entries
    }
  }
}
/**
 * What a build now would list, counted (the SEO audit): live, listed
 * pages with an address, and the live, listed pages a build skips for
 * having none.
 */
export async function sitemapCounts(
  container: MedusaContainer,
  locale: string = CATALOG_LOCALE
): Promise<{ expected: number; pathless: number }> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  const counts = { expected: 0, pathless: 0 }
  for (const spec of await kindsOn(container)) {
    const filters = await filtersOf(container, spec)
    for (let skip = 0; ; skip += PAGE) {
      const { data } = await query.graph({
        entity: spec.entity,
        fields: [
          "id",
          "seo_meta.robots_override",
          "seo_meta.canonical_override",
          ...(spec.fields ?? []),
        ],
        filters,
        pagination: { skip, take: PAGE, order: { id: "ASC" } },
      })
      const ids = (data as Row[]).filter((row) => kept(spec, row)).map((row) => row.id)
      const withPath = ids.length
        ? new Set(
            (
              await registry.listUrlEntries(
                {
                  locale,
                  entity_type: spec.type,
                  entity_id: ids,
                  status: "active",
                },
                { select: ["entity_id"] }
              )
            ).map((entry) => entry.entity_id)
          ).size
        : 0
      counts.expected += withPath
      counts.pathless += ids.length - withPath
      if (data.length < PAGE) {
        break
      }
    }
  }
  // The blog's archives and authors with live posts (adr/0019 ek 2026-11-03, adr/0060)
  counts.expected += (await blogSitemapPaths(container)).length
  return counts
}

/**
 * The storefront's own index pages (F18): the home page, the whole
 * catalogue and the category and brand indexes (always there, docs/20),
 * and the blog, the reviews page and the sale page once they have
 * something to show. No date: they change with everything under them.
 */
async function siteEntries(container: MedusaContainer, origin: string): Promise<SitemapEntry[]> {
  const [posts, reviews, sale] = await Promise.all([
    container
      .resolve<ContentModuleService>(CONTENT_MODULE)
      .listContentEntries({ kind: "post", status: "published" }, { select: ["id"], take: 1 }),
    container
      .resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
      .listProductReviews({ status: "approved" }, { select: ["id"], take: 1 }),
    isAnythingOnSale(container),
  ])
  return [
    { loc: `${origin}/`, lastmod: null },
    { loc: `${origin}/magaza`, lastmod: null },
    { loc: `${origin}/kategoriler`, lastmod: null },
    { loc: `${origin}/markalar`, lastmod: null },
    ...(posts.length > 0 ? [{ loc: `${origin}/blog`, lastmod: null }] : []),
    ...(reviews.length > 0 ? [{ loc: `${origin}/yorumlar`, lastmod: null }] : []),
    // Noindex while nothing is on sale (adr/0019 ek 2026-11-03)
    ...(sale ? [{ loc: `${origin}${SALE_PATH}`, lastmod: null }] : []),
  ]
}

export interface BuiltSitemap {
  /** The index first (`sitemap.xml`), then a file per kind and page of URLs. */
  files: SitemapFile[]
  urls: number
}

/** Every sitemap file, or null while the shop has no canonical host (URLs must be absolute). */
export async function buildSitemap(container: MedusaContainer): Promise<BuiltSitemap | null> {
  const shop = await shopOf(container)
  if (!shop.canonicalHost) {
    return null
  }
  const origin = `https://${shop.canonicalHost}`
  const files: SitemapFile[] = [...urlsetFiles("site", await siteEntries(container, origin))]
  const languages: Languages = {
    host: shop.canonicalHost,
    locales: shop.locales ?? [],
    xDefault: shop.xDefault ?? null,
  }
  for (const spec of await kindsOn(container)) {
    const entries = await entriesOf(container, spec, origin, languages)
    for (const [locale, list] of entries) {
      files.push(...urlsetFiles(kindIn(spec.kind, locale), list))
    }
  }
  // The blog's archives and authors (adr/0019 ek 2026-11-03, adr/0060); no date: posts change them
  const archives = await blogSitemapPaths(container)
  files.push(
    ...urlsetFiles(
      "blog",
      archives.map((path) => ({ loc: new URL(path, origin).href, lastmod: null }))
    )
  )
  const now = new Date()
  const index: SitemapFile = {
    name: "sitemap.xml",
    content: sitemapIndex(
      files.map((file) => ({ name: file.name, lastmod: now })),
      origin
    ),
    urls: 0,
  }
  return { files: [index, ...files], urls: files.reduce((total, file) => total + file.urls, 0) }
}
