import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { CATALOG_LOCALE } from "../../../lib/seo/locales"
import type { TranslationStatus } from "../../../lib/translations"
import { SEO_ENTITIES, seoEntityFilter } from "../entities"
import type { SeoEntityType, SeoValues } from "../entities"

/** A `seo_meta` row as the workflow reads it (adr/0015, adr/0089). */
export type StoredSeoMeta = SeoValues & {
  id: string
  title_hash: string | null
  description_hash: string | null
  locale?: string
  translation_status?: TranslationStatus
}

/** A page's source (default language) row and, when asked, its row in `locale`. */
export interface PageSeoRows {
  source: StoredSeoMeta | null
  /** The row in `locale`; the source itself for the default language. */
  row: StoredSeoMeta | null
}

type Linked = StoredSeoMeta & { translations?: (StoredSeoMeta & { deleted_at?: unknown })[] }

/**
 * The page's SEO rows: the linked source row and, for another language,
 * its sibling row (adr/0089). Not found when the page is unknown.
 */
export async function pageSeoRows(
  container: MedusaContainer,
  type: SeoEntityType,
  id: string,
  locale: string = CATALOG_LOCALE
): Promise<PageSeoRows> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const translated = locale !== CATALOG_LOCALE
  const { data } = await query.graph({
    entity: SEO_ENTITIES[type].entity,
    fields: ["id", "seo_meta.*", ...(translated ? ["seo_meta.translations.*"] : [])],
    filters: seoEntityFilter(type, id),
  })
  const page = data[0] as { id: string; seo_meta?: Linked | null } | undefined
  if (!page) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "seo.entity_unknown")
  }
  const linked = page.seo_meta ?? null
  if (!translated) {
    return { source: linked, row: linked }
  }
  const sibling =
    linked?.translations?.find((each) => each.locale === locale && !each.deleted_at) ?? null
  return { source: linked, row: sibling }
}

/**
 * How many other rows of the same page type and language carry the same
 * title or description hash: duplicates are within a language (adr/0089).
 */
export async function countSameSeoText(
  container: MedusaContainer,
  type: SeoEntityType,
  locale: string,
  field: "title_hash" | "description_hash",
  hash: string | null,
  ownId: string | null
): Promise<number> {
  if (!hash) {
    return 0
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "seo_meta",
    fields: ["id"],
    filters: { entity_type: type, locale, [field]: hash },
  })
  return (data as { id: string }[]).filter((row) => row.id !== ownId).length
}
