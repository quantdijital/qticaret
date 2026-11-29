import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  SEO_ENTITIES,
  SEO_FIELDS,
  isSeoEntityType,
  seoEntityFilter,
} from "../../../../workflows/seo/entities"
import { REGISTRY_TYPES } from "../../../../workflows/seo/locale-slugs/records"
import { URL_REGISTRY_MODULE } from "../../../../modules/url-registry"
import type UrlRegistryModuleService from "../../../../modules/url-registry/service"
import type { AuditedResource, GraphQuery, Resolver, Snapshot } from "../types"
import { ID } from "../types"

/**
 * A page's own SEO fields (adr/0015, adr/0011): title, description, focus
 * keyword, canonical and robots overrides, OG image and its alt text,
 * before and after. Hashes are derived and left out.
 */
async function seoSnapshot(scope: Resolver, type: string, id: string): Promise<Snapshot> {
  if (!isSeoEntityType(type)) {
    return {}
  }
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as GraphQuery
  const { data } = await query.graph({
    entity: SEO_ENTITIES[type].entity,
    fields: SEO_FIELDS.map((field) => `seo_meta.${field}`),
    filters: seoEntityFilter(type, id),
  })
  const row = data[0] as { seo_meta?: Record<string, unknown> | null } | undefined
  return row
    ? Object.fromEntries(SEO_FIELDS.map((field) => [field, row.seo_meta?.[field] ?? null]))
    : {}
}

/** A record's path in one language (docs/24 §3 C3), before and after; null when it has none there. */
async function localePathSnapshot(
  scope: Resolver,
  type: string,
  id: string,
  locale: string
): Promise<Snapshot> {
  if (!isSeoEntityType(type)) {
    return {}
  }
  const registry = scope.resolve(URL_REGISTRY_MODULE) as UrlRegistryModuleService
  const [entry] = await registry.listUrlEntries(
    { locale, entity_type: REGISTRY_TYPES[type], entity_id: id, status: "active" },
    { take: 1, select: ["path"] }
  )
  return { locale, path: entry?.path ?? null }
}

const LOCALE_SLUG_PATTERN = new RegExp(
  `^/admin/seo/(?<type>[a-z_]+)/(?<id>${ID})/slugs/(?<locale>[a-z]{2})$`,
  "i"
)

const localeSlugResource = (method: "PUT" | "DELETE"): AuditedResource => ({
  method,
  route: `${method} /admin/seo/:entity_type/:entity_id/slugs/:locale`,
  pattern: LOCALE_SLUG_PATTERN,
  resourceType: "url_entry",
  resourceId: (params) =>
    params["type"] && params["id"] && params["locale"]
      ? `${params["type"]}:${params["id"]}:${params["locale"]}`
      : null,
  snapshot: ({ scope, params }) =>
    localePathSnapshot(scope, params["type"] ?? "", params["id"] ?? "", params["locale"] ?? ""),
})

export const SEO_RESOURCES: readonly AuditedResource[] = [
  localeSlugResource("PUT"),
  localeSlugResource("DELETE"),
  {
    method: "PUT",
    route: "PUT /admin/seo/:entity_type/:entity_id",
    pattern: new RegExp(`^/admin/seo/(?<type>[a-z]+)/(?<id>${ID})$`, "i"),
    resourceType: "seo_meta",
    resourceId: (params) =>
      params["type"] && params["id"] ? `${params["type"]}:${params["id"]}` : null,
    snapshot: ({ scope, params }) => seoSnapshot(scope, params["type"] ?? "", params["id"] ?? ""),
  },
]
