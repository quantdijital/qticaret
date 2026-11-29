import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { CATALOG_LOCALE, STOREFRONT_LOCALES, storefrontPathIn } from "../../../lib/seo/locales"
import { slugOfPath } from "../../../lib/seo/locale-paths"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import type UrlRegistryModuleService from "../../../modules/url-registry/service"
import type { UrlOwner } from "../../../modules/url-registry/validation"
import { CATALOG_ENTITY_TYPES } from "../../catalog/entity-paths"
import { SEO_ENTITIES, seoEntityFilter } from "../entities"
import type { SeoEntityType } from "../entities"

/**
 * The records a slug can be set for in another language (docs/24 §3 C3):
 * every page type with SEO fields (adr/0015), named as the SEO routes name
 * them, and their type in the URL registry.
 */
export const REGISTRY_TYPES: Readonly<Record<SeoEntityType, string>> = {
  product: CATALOG_ENTITY_TYPES.product,
  category: CATALOG_ENTITY_TYPES.category,
  collection: CATALOG_ENTITY_TYPES.collection,
  brand: CATALOG_ENTITY_TYPES.brand,
  page: CATALOG_ENTITY_TYPES.page,
  post: CATALOG_ENTITY_TYPES.post,
  landing: CATALOG_ENTITY_TYPES.landing,
  post_category: CATALOG_ENTITY_TYPES.post_category,
  post_tag: CATALOG_ENTITY_TYPES.post_tag,
  post_author: CATALOG_ENTITY_TYPES.post_author,
}

/** The record's owner key in the URL registry; one that is not there is a 404. */
export async function registryOwner(
  container: MedusaContainer,
  type: SeoEntityType,
  id: string
): Promise<UrlOwner> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: SEO_ENTITIES[type].entity,
    fields: ["id"],
    filters: seoEntityFilter(type, id),
  })
  if (data.length === 0) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "seo.entity_unknown")
  }
  return { entity_type: REGISTRY_TYPES[type], entity_id: id }
}

export interface LocaleSlug {
  slug: string
  /** As stored, without the language's prefix (`/product/chef-knife`). */
  path: string
  /** As a visitor sees it (`/en/product/chef-knife`). */
  url: string
  /** Earlier paths kept for their 301 to this one. */
  old_paths: string[]
}

/**
 * A record's slug in each language other than the default: null where it
 * has none, so no URL in that language (docs/24 §7 K10).
 */
export async function localeSlugsOf(
  container: MedusaContainer,
  owner: UrlOwner
): Promise<Record<string, LocaleSlug | null>> {
  const locales = STOREFRONT_LOCALES.filter((locale) => locale !== CATALOG_LOCALE)
  const entries = await container
    .resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
    .listUrlEntries(
      { locale: locales, entity_type: owner.entity_type, entity_id: owner.entity_id },
      { select: ["locale", "path", "status"], order: { created_at: "DESC" } }
    )
  return Object.fromEntries(
    locales.map((locale): [string, LocaleSlug | null] => {
      const own = entries.filter((entry) => entry.locale === locale)
      const active = own.find((entry) => entry.status === "active")
      return [
        locale,
        active
          ? {
              slug: slugOfPath(active.path),
              path: active.path,
              url: storefrontPathIn(locale, active.path),
              old_paths: own.filter((entry) => entry.status === "reserved").map((e) => e.path),
            }
          : null,
      ]
    })
  )
}

const ownerKey = (owner: UrlOwner): string => `${owner.entity_type}|${owner.entity_id}`

/**
 * Which languages each record has a URL in, and its path there (stored
 * form): what an hreflang set or a sitemap's alternates are built from
 * (docs/24 B-5, C8). Only the languages asked for; a record with none is absent.
 */
export async function pathsByLocale(
  container: MedusaContainer,
  owners: UrlOwner[],
  locales: readonly string[] = STOREFRONT_LOCALES
): Promise<Map<string, Record<string, string>>> {
  const found = new Map<string, Record<string, string>>()
  if (owners.length === 0 || locales.length === 0) {
    return found
  }
  const entries = await container
    .resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
    .listUrlEntries(
      {
        locale: [...locales],
        entity_type: [...new Set(owners.map((owner) => owner.entity_type))],
        entity_id: owners.map((owner) => owner.entity_id),
        status: "active",
      },
      { select: ["locale", "path", "entity_type", "entity_id"] }
    )
  const asked = new Set(owners.map(ownerKey))
  for (const entry of entries) {
    const key = ownerKey(entry)
    if (asked.has(key)) {
      found.set(key, { ...found.get(key), [entry.locale]: entry.path })
    }
  }
  return found
}
