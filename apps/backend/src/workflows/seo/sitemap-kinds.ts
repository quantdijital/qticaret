import type { MedusaContainer } from "@medusajs/framework/types"
import { ORIGINALITY } from "../../lib/content/originality"
import { COLLECTION_LIVE_FIELDS, isCollectionShown } from "../catalog/collection-fields"
import { collectionsOn } from "../catalog/collections-flag"
import { CATALOG_ENTITY_TYPES } from "../catalog/entity-paths"
import { liveLandingFilters } from "../content/landing-facet"
/**
 * The sitemap's pages (docs/13 §6): live products, categories, brands and
 * collections at their paths now. Left out: pages marked noindex, landing
 * pages served noindex for their text, and pages whose canonical points
 * elsewhere (only canonical URLs belong here).
 */

export const PAGE = 1_000

export interface Row {
  id: string
  updated_at?: string | Date | null
  revised_at?: string | Date | null
  published_at?: string | Date | null
  images?: ({ url: string } | null)[] | null
  seo_meta?: { robots_override?: string | null; canonical_override?: string | null } | null
}

export interface KindSpec {
  kind: string
  entity: string
  type: string
  filters: Record<string, unknown>
  /** Filters read at build time, in place of `filters` (a landing page's category must show). */
  filtersOf?: (container: MedusaContainer) => Promise<Record<string, unknown>>
  images: boolean
  /** Linked fields a query cannot filter by, read and then checked (a collection's visibility). */
  fields?: readonly string[]
  keep?: (row: Record<string, unknown>) => boolean
  /** The fields whose date is the page's last meaningful change, first set first; else `updated_at`. */
  changed?: readonly ("revised_at" | "published_at")[]
  /** Whether the kind has pages at all (collections off: none listed). */
  enabled?: (container: MedusaContainer) => Promise<boolean>
}

export const KINDS: readonly KindSpec[] = [
  {
    kind: "products",
    entity: "product",
    type: CATALOG_ENTITY_TYPES.product,
    filters: { status: "published" },
    images: true,
  },
  {
    kind: "categories",
    entity: "product_category",
    type: CATALOG_ENTITY_TYPES.category,
    filters: { is_active: true, is_internal: false },
    images: false,
  },
  {
    kind: "brands",
    entity: "brand",
    type: CATALOG_ENTITY_TYPES.brand,
    filters: { is_active: true },
    images: false,
  },
  {
    kind: "collections",
    entity: "product_collection",
    type: CATALOG_ENTITY_TYPES.collection,
    filters: {},
    // A collection the shop hid is no page (Ürünler > Koleksiyonlar)
    fields: COLLECTION_LIVE_FIELDS,
    keep: isCollectionShown,
    enabled: collectionsOn,
    images: false,
  },
  // F3.16
  {
    kind: "pages",
    entity: "content_entry",
    type: CATALOG_ENTITY_TYPES.page,
    filters: { kind: "page", status: "published" },
    images: false,
    // A cover or status change is no change of the text (docs/13 §6)
    changed: ["revised_at", "published_at"],
  },
  {
    kind: "posts",
    entity: "content_entry",
    type: CATALOG_ENTITY_TYPES.post,
    filters: { kind: "post", status: "published" },
    images: false,
    changed: ["revised_at", "published_at"],
  },
  {
    kind: "landings",
    entity: "landing_page",
    type: CATALOG_ENTITY_TYPES.landing,
    filters: { status: "published" },
    // Under 30% of its own text a page is served noindex (adr/0019 Ek 2026-11-05): out, as any noindex page
    filtersOf: async (container) => ({
      ...(await liveLandingFilters(container)),
      originality: { $gte: ORIGINALITY.noindex },
    }),
    images: false,
    changed: ["revised_at", "published_at"],
  },
]

export const filtersOf = async (container: MedusaContainer, spec: KindSpec) =>
  spec.filtersOf ? spec.filtersOf(container) : spec.filters

/** The kinds that have pages now (a switched-off kind lists none). */
export async function kindsOn(container: MedusaContainer): Promise<KindSpec[]> {
  const on = await Promise.all(
    KINDS.map((spec) => (spec.enabled ? spec.enabled(container) : Promise.resolve(true)))
  )
  return KINDS.filter((_, index) => on[index])
}

// A page that asks not to be indexed, or names another page as canonical, stays out
export const listed = (row: Row): boolean =>
  !row.seo_meta?.robots_override?.startsWith("noindex") && !row.seo_meta?.canonical_override

// Listed, and live by what its query could not filter (a hidden collection)
export const kept = (spec: KindSpec, row: Row): boolean =>
  listed(row) && (spec.keep ? spec.keep(row as unknown as Record<string, unknown>) : true)
