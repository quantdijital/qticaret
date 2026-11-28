import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { chunksOf } from "../../lib/catalog"
import { URL_REGISTRY_MODULE } from "../../modules/url-registry"
import type UrlRegistryModuleService from "../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES, CATALOG_LOCALE } from "../catalog/entity-paths"
import { authorPostCounts } from "../content/author-reads"
import { termEntityType } from "../content/paths"
import { postCounts } from "../content/term-reads"

interface TermRow {
  id: string
  kind: "category" | "tag"
  seo_meta?: { robots_override?: string | null; canonical_override?: string | null } | null
}

/**
 * The blog's archives in the sitemap (adr/0019 ek 2026-11-03, the `blog`
 * file): categories and tags with at least one live post, at their active
 * paths, unless marked noindex or canonical elsewhere. An empty archive is
 * noindex, so it stays out.
 */
export async function termSitemapPaths(
  container: MedusaContainer,
  locale: string = CATALOG_LOCALE
): Promise<string[]> {
  const live = await postCounts(container, null, { live: true })
  const ids = [...live.keys()]
  const found: string[] = []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  for (const chunk of chunksOf(ids)) {
    const { data } = await query.graph({
      entity: "content_term",
      fields: ["id", "kind", "seo_meta.robots_override", "seo_meta.canonical_override"],
      filters: { id: chunk },
    })
    const rows = (data as TermRow[]).filter(
      (row) =>
        !row.seo_meta?.robots_override?.startsWith("noindex") && !row.seo_meta?.canonical_override
    )
    if (rows.length === 0) {
      continue
    }
    const paths = await registry.listUrlEntries(
      {
        locale,
        entity_type: [...new Set(rows.map((row) => termEntityType(row.kind)))],
        entity_id: rows.map((row) => row.id),
        status: "active",
      },
      { select: ["path"] }
    )
    found.push(...paths.map((entry) => entry.path))
  }
  return found.sort()
}

/**
 * Blog authors' pages in the sitemap (adr/0060, the `blog` file): authors
 * with at least one live post, at their active paths, unless marked
 * noindex or canonical elsewhere. A page with none is noindex, so it
 * stays out.
 */
export async function authorSitemapPaths(
  container: MedusaContainer,
  locale: string = CATALOG_LOCALE
): Promise<string[]> {
  const ids = [...(await authorPostCounts(container, null, { live: true })).keys()]
  const found: string[] = []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  for (const chunk of chunksOf(ids)) {
    const { data } = await query.graph({
      entity: "content_author",
      fields: ["id", "seo_meta.robots_override", "seo_meta.canonical_override"],
      filters: { id: chunk },
    })
    const rows = (data as Omit<TermRow, "kind">[]).filter(
      (row) =>
        !row.seo_meta?.robots_override?.startsWith("noindex") && !row.seo_meta?.canonical_override
    )
    if (rows.length === 0) {
      continue
    }
    const paths = await registry.listUrlEntries(
      {
        locale,
        entity_type: CATALOG_ENTITY_TYPES.post_author,
        entity_id: rows.map((row) => row.id),
        status: "active",
      },
      { select: ["path"] }
    )
    found.push(...paths.map((entry) => entry.path))
  }
  return found.sort()
}

/** The blog file's pages: the archives with live posts, then the authors with them. */
export async function blogSitemapPaths(container: MedusaContainer): Promise<string[]> {
  const [archives, authors] = await Promise.all([
    termSitemapPaths(container),
    authorSitemapPaths(container),
  ])
  return [...archives, ...authors]
}
