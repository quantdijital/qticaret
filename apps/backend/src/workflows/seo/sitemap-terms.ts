import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { chunksOf } from "../../lib/catalog"
import { hreflangSet } from "../../lib/seo/hreflang"
import type { HreflangInput } from "../../lib/seo/hreflang"
import { gatedLanguagesOf } from "../../lib/seo/locale-gate"
import { storefrontPathIn } from "../../lib/seo/locales"
import type { SitemapEntry } from "../../lib/seo/sitemap"
import { URL_REGISTRY_MODULE } from "../../modules/url-registry"
import type UrlRegistryModuleService from "../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES, CATALOG_LOCALE } from "../catalog/entity-paths"
import { authorPostCounts } from "../content/author-reads"
import { termEntityType } from "../content/paths"
import { postCounts } from "../content/term-reads"
import { wholeIn } from "./locale-gate"

interface ListedRow {
  id: string
  kind?: "category" | "tag"
  seo_meta?: { robots_override?: string | null; canonical_override?: string | null } | null
}

/** A page the blog file lists: its record and its registry entity type. */
interface Listed {
  id: string
  type: string
}

/** The languages the sitemap lists besides Turkish, and how a URL names its versions. */
export type BlogLanguages = Omit<HreflangInput, "locale" | "paths">

const indexable = (row: ListedRow): boolean =>
  !row.seo_meta?.robots_override?.startsWith("noindex") && !row.seo_meta?.canonical_override

/** These records' rows, not marked noindex or canonical elsewhere. */
async function indexableRows(
  container: MedusaContainer,
  entity: "content_term" | "content_author",
  ids: readonly string[]
): Promise<ListedRow[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const found: ListedRow[] = []
  for (const chunk of chunksOf([...ids])) {
    const { data } = await query.graph({
      entity,
      fields: [
        "id",
        ...(entity === "content_term" ? ["kind"] : []),
        "seo_meta.robots_override",
        "seo_meta.canonical_override",
      ],
      filters: { id: chunk },
    })
    found.push(...(data as ListedRow[]).filter(indexable))
  }
  return found
}

/**
 * The blog's archives and authors the sitemap lists (adr/0019 ek
 * 2026-11-03, adr/0060): categories, tags and authors with at least one
 * live post, unless marked noindex or canonical elsewhere. An empty one
 * is noindex, so it stays out.
 */
async function listedPages(container: MedusaContainer): Promise<Listed[]> {
  const [terms, authors] = await Promise.all([
    postCounts(container, null, { live: true }),
    authorPostCounts(container, null, { live: true }),
  ])
  const [termRows, authorRows] = await Promise.all([
    indexableRows(container, "content_term", [...terms.keys()]),
    indexableRows(container, "content_author", [...authors.keys()]),
  ])
  return [
    ...termRows.map((row) => ({ id: row.id, type: termEntityType(row.kind ?? "category") })),
    ...authorRows.map((row) => ({ id: row.id, type: CATALOG_ENTITY_TYPES.post_author })),
  ]
}

/**
 * One kind's pages in each language listed (docs/24 C8, K8): Turkish at
 * every active path; another language where the storefront draws the
 * kind, the page whole there (a served row and a post open there, the
 * index gate), each naming its versions in the others.
 */
async function entriesOfType(
  container: MedusaContainer,
  type: string,
  ids: readonly string[],
  origin: string,
  languages: BlogLanguages
): Promise<Map<string, SitemapEntry[]>> {
  const listedIn = [CATALOG_LOCALE, ...gatedLanguagesOf(languages.locales, type)]
  const entries = new Map<string, SitemapEntry[]>(listedIn.map((locale) => [locale, []]))
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  for (const chunk of chunksOf([...ids])) {
    const [found, whole] = await Promise.all([
      registry.listUrlEntries(
        { locale: listedIn, entity_type: type, entity_id: chunk, status: "active" },
        { select: ["entity_id", "path", "locale"] }
      ),
      wholeIn(container, type, chunk, listedIn),
    ])
    const paths = new Map<string, Record<string, string>>()
    for (const entry of found) {
      if (whole.get(entry.locale)?.has(entry.entity_id)) {
        paths.set(entry.entity_id, { ...paths.get(entry.entity_id), [entry.locale]: entry.path })
      }
    }
    for (const own of paths.values()) {
      for (const locale of listedIn) {
        const path = own[locale]
        if (!path) {
          continue
        }
        const alternates = hreflangSet({ locale, paths: own, ...languages })
        // No date: posts change them
        entries.get(locale)?.push({
          loc: new URL(storefrontPathIn(locale, path), origin).href,
          lastmod: null,
          ...(alternates.length > 0 ? { alternates } : {}),
        })
      }
    }
  }
  return entries
}

/**
 * The blog file's pages in each language (Turkish first): the archives with
 * live posts, then the authors with them, by URL.
 */
export async function blogSitemapEntries(
  container: MedusaContainer,
  origin: string,
  languages: BlogLanguages
): Promise<Map<string, SitemapEntry[]>> {
  const pages = await listedPages(container)
  const types = [...new Set(pages.map((page) => page.type))]
  const answer = new Map<string, SitemapEntry[]>([[CATALOG_LOCALE, []]])
  for (const type of types) {
    const ids = pages.filter((page) => page.type === type).map((page) => page.id)
    for (const [locale, list] of await entriesOfType(container, type, ids, origin, languages)) {
      answer.set(locale, [...(answer.get(locale) ?? []), ...list])
    }
  }
  for (const list of answer.values()) {
    list.sort((a, b) => (a.loc < b.loc ? -1 : a.loc > b.loc ? 1 : 0))
  }
  return answer
}

/** The blog file's Turkish pages' paths: what the SEO audit counts. */
export async function blogSitemapPaths(container: MedusaContainer): Promise<string[]> {
  const pages = await listedPages(container)
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  const found: string[] = []
  for (const chunk of chunksOf(pages)) {
    const paths = await registry.listUrlEntries(
      {
        locale: CATALOG_LOCALE,
        entity_type: [...new Set(chunk.map((page) => page.type))],
        entity_id: chunk.map((page) => page.id),
        status: "active",
      },
      { select: ["path"] }
    )
    found.push(...paths.map((entry) => entry.path))
  }
  return found.sort()
}
