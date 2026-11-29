import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { parseEnv } from "../../../lib/env"
import { brandPath, categoryPath, collectionPath, productPath } from "../../../lib/seo"
import { hostFinding, robotsFinding, sitemapFinding } from "../../../lib/seo/audit"
import type { AuditFinding } from "../../../lib/seo/audit"
import { LISTING_PARAMS } from "../../../lib/seo/facets"
import { robotsTxt } from "../../../lib/seo/robots"
import { localeDisallowLines } from "../../../lib/seo/robots-locales"
import { ASYNC_JOB_MODULE } from "../../../modules/async-job"
import type AsyncJobModuleService from "../../../modules/async-job/service"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type { SeoSettings } from "../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { SEO_SITEMAPS_MODULE } from "../../../modules/seo-sitemaps"
import type SeoSitemapsModuleService from "../../../modules/seo-sitemaps/service"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import type UrlRegistryModuleService from "../../../modules/url-registry/service"
import { STOREFRONT_LOCALES, storefrontPathIn } from "../../../lib/seo/locales"
import { CATALOG_ENTITY_TYPES } from "../../catalog/entity-paths"
import { listingFilterKeys } from "../listing"
import { shopOf } from "../payload-sources"
import { sitemapCounts } from "../sitemap-build"

/** The home page and a page of each kind in the shop's URL style: what robots.txt must let in. */
const samplePages = (style: SeoSettings["url_style"]): string[] => [
  "/",
  productPath("ornek-urun", style.product),
  categoryPath(["ornek-kategori"], style.category),
  // A subcategory: the prefixed and nested styles carry the tree (adr/0017 Ek 2026-11-23)
  categoryPath(["ornek-kategori", "ornek-alt-kategori"], style.category),
  // A facet landing page sits under its category (F3.16)
  `${categoryPath(["ornek-kategori"], style.category)}/ornek-filtre`,
  brandPath("ornek-marka", style.brand),
  collectionPath("ornek-koleksiyon"),
]

// Filtered, priced and sorted listings the file should keep crawlers off (docs/13 §7):
// each kind of parameter, and one of the shop's own filters
const sampleFacets = (style: SeoSettings["url_style"], filterKeys: Set<string>): string[] => {
  const category = categoryPath(["ornek-kategori"], style.category)
  const [filter] = [...filterKeys].sort()
  return [
    `${category}?${LISTING_PARAMS.brand}=ornek-marka`,
    ...(filter ? [`${category}?${filter}=ornek-deger`] : []),
    `${category}?${LISTING_PARAMS.price}=100-500`,
    `${category}?${LISTING_PARAMS.page}=2&${LISTING_PARAMS.sort}=yeni`,
  ]
}

// Enough of the shop's top categories to catch a rule that closes one by its name's start
const ROOT_SAMPLES = 50

/**
 * The shop's live top categories at their paths: a bare prefix rule
 * (`Disallow: /hesap`) closes `/hesap-makineleri` too, which no made-up
 * sample shows (adr/0017 Ek 2026-11-23). In every storefront language,
 * as visitors reach them (`/en/...`; docs/24 §3 B-4).
 */
async function rootCategoryPaths(container: MedusaContainer): Promise<string[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_category",
    fields: ["id"],
    filters: { parent_category_id: null, is_active: true, is_internal: false },
    pagination: { take: ROOT_SAMPLES },
  })
  const ids = (data as { id: string }[]).map((row) => row.id)
  if (ids.length === 0) {
    return []
  }
  const entries = await container
    .resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
    .listUrlEntries(
      {
        locale: [...STOREFRONT_LOCALES],
        entity_type: CATALOG_ENTITY_TYPES.category,
        entity_id: ids,
        status: "active",
      },
      { select: ["locale", "path"] }
    )
  return entries.map((entry) => storefrontPathIn(entry.locale, entry.path))
}

/** S-HOST-01, S-ROBOTS-01 and S-SITEMAP-01: what lets search engines in and shows them around. */
export async function siteFindings(
  container: MedusaContainer,
  now: Date
): Promise<(AuditFinding | null)[]> {
  const shop = await shopOf(container)
  const seo = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("seo")) as unknown as SeoSettings
  const hasHost = Boolean(shop.canonicalHost)
  const [filterKeys, roots] = await Promise.all([
    listingFilterKeys(container),
    rootCategoryPaths(container),
  ])
  // What `/robots.txt` serves now, built as its route builds it
  const robots = robotsTxt({
    template: seo.robots_txt,
    sitemapUrl: hasHost ? `https://${String(shop.canonicalHost)}/sitemap.xml` : null,
    preset: seo.ai_crawler_preset,
    indexing: shop.indexing,
    filterKeys,
    localeLines: localeDisallowLines(seo.storefront_locales),
  })

  const sitemaps = container.resolve<SeoSitemapsModuleService>(SEO_SITEMAPS_MODULE)
  const state = await sitemaps.currentState()
  const files = await sitemaps.listSitemapFiles({}, { select: ["name", "url_count"] })
  const [lastRun] = await container
    .resolve<AsyncJobModuleService>(ASYNC_JOB_MODULE)
    .listAsyncJobs(
      { type: "seo.sitemap", status: ["succeeded", "failed"] },
      { order: { created_at: "DESC" }, take: 1, select: ["status"] }
    )
  const counts = hasHost ? await sitemapCounts(container) : { expected: 0, pathless: 0 }

  return [
    hostFinding({
      host: shop.canonicalHost,
      isIndexingOn: shop.indexing,
      isStaging: parseEnv().NODE_ENV === "staging",
    }),
    // A shop kept out of search on purpose is S-HOST-01's finding, not its robots file's
    shop.indexing
      ? robotsFinding(
          robots,
          hasHost,
          [...new Set([...samplePages(seo.url_style), ...roots])],
          sampleFacets(seo.url_style, filterKeys)
        )
      : null,
    sitemapFinding(
      {
        hasHost,
        generatedAt: state?.generated_at ? new Date(state.generated_at) : null,
        isDirty: Boolean(state?.dirty_since),
        hasFailedRun: lastRun?.status === "failed",
        urls: files.reduce((total, file) => total + file.url_count, 0),
        ...counts,
      },
      now
    ),
  ]
}
