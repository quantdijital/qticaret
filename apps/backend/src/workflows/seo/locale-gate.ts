import type { MedusaContainer } from "@medusajs/framework/types"
import { DRAWN_IN_LANGUAGE, gatedLanguagesOf } from "../../lib/seo/locale-gate"
import type { GatedKind } from "../../lib/seo/locale-gate"
import type { TranslationModel } from "../../lib/translations"
import { URL_REGISTRY_MODULE } from "../../modules/url-registry"
import type UrlRegistryModuleService from "../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES, CATALOG_LOCALE } from "../catalog/entity-paths"
import { methodOf } from "../translations/target"
import type { Row } from "../translations/target"
import { servedTranslations } from "../translations/store-reads"
import { translationTargetOf } from "../translations/targets"

/**
 * The index gate for records (docs/24 C8, `lib/seo/locale-gate.ts`): which
 * of a kind's records are whole and approved in a language, and a record's
 * gated paths. A record kind is checked through the model that holds its
 * language rows, keyed by the record's own id. A kind with no such model
 * yet (a product's own title is Medusa's translation; categories,
 * collections, blog archives and authors get theirs with C4 part 2) is
 * never whole: it stays closed until its checker is added here.
 */
const RECORD_MODELS: Readonly<Record<string, TranslationModel>> = {
  [CATALOG_ENTITY_TYPES.page]: "content_entry",
  [CATALOG_ENTITY_TYPES.post]: "content_entry",
  [CATALOG_ENTITY_TYPES.landing]: "landing_page",
  [CATALOG_ENTITY_TYPES.brand]: "brand",
}

/** The model holding a record kind's language rows, or null while it has none checked. */
export const recordModelOf = (entityType: string): TranslationModel | null =>
  Object.hasOwn(RECORD_MODELS, entityType) ? (RECORD_MODELS[entityType] ?? null) : null

/** The ids among `ids` whose texts are whole and approved in `locale` (Turkish: all). */
export async function wholeRecordsIn(
  container: Pick<MedusaContainer, "resolve">,
  entityType: string,
  ids: readonly string[],
  locale: string
): Promise<Set<string>> {
  if (locale === CATALOG_LOCALE) {
    return new Set(ids)
  }
  const model = recordModelOf(entityType)
  if (!model || ids.length === 0) {
    return new Set()
  }
  // The modules' lists keep to source rows: a language row is never measured as a source
  const sources = (await methodOf(
    container,
    translationTargetOf(model),
    "list"
  )({ id: [...ids] }, { take: null })) as Row[]
  const served = await servedTranslations(container, model, sources, locale)
  return new Set(served.keys())
}

/**
 * A record's active path in Turkish and in each language the gate opened
 * it in (`enabled`: the shop's turned-on languages): what its hreflang set
 * and its own page's robots are built from. Turkish only, and no query,
 * while no turned-on language draws the kind.
 */
export async function gatedPathsOf(
  container: Pick<MedusaContainer, "resolve">,
  owner: { entity_type: string; entity_id: string },
  enabled: readonly string[],
  drawn: Readonly<Record<string, readonly GatedKind[]>> = DRAWN_IN_LANGUAGE
): Promise<Record<string, string>> {
  const languages = gatedLanguagesOf(enabled, owner.entity_type, drawn)
  if (languages.length === 0) {
    return {}
  }
  const [entries, whole] = await Promise.all([
    container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE).listUrlEntries(
      {
        locale: [CATALOG_LOCALE, ...languages],
        entity_type: owner.entity_type,
        entity_id: owner.entity_id,
        status: "active",
      },
      { select: ["locale", "path"] }
    ),
    Promise.all(
      languages.map(async (locale) => {
        const ids = await wholeRecordsIn(container, owner.entity_type, [owner.entity_id], locale)
        return [locale, ids.has(owner.entity_id)] as const
      })
    ),
  ])
  const open = new Set([CATALOG_LOCALE, ...whole.filter(([, ok]) => ok).map(([locale]) => locale)])
  return Object.fromEntries(
    entries.filter((entry) => open.has(entry.locale)).map((entry) => [entry.locale, entry.path])
  )
}

/**
 * Every turned-on language's map of whole records of a kind (`wholeRecordsIn`),
 * Turkish's all of them, without a query.
 */
export async function wholeIn(
  container: Pick<MedusaContainer, "resolve">,
  entityType: string,
  ids: readonly string[],
  locales: readonly string[]
): Promise<Map<string, Set<string>>> {
  const pairs = await Promise.all(
    locales.map(
      async (locale) => [locale, await wholeRecordsIn(container, entityType, ids, locale)] as const
    )
  )
  return new Map(pairs)
}
