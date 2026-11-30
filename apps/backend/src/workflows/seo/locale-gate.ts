import type { MedusaContainer } from "@medusajs/framework/types"
import { DRAWN_IN_LANGUAGE, gatedLanguagesOf } from "../../lib/seo/locale-gate"
import type { GatedKind } from "../../lib/seo/locale-gate"
import type { TranslationModel } from "../../lib/translations"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { SeoSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { URL_REGISTRY_MODULE } from "../../modules/url-registry"
import type UrlRegistryModuleService from "../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES, CATALOG_LOCALE } from "../catalog/entity-paths"
import { authorPostCounts } from "../content/author-reads"
import { postCounts } from "../content/term-reads"
import { isCoreKind, wholeCoreRecordsIn } from "./core-translations"
import { methodOf } from "../translations/target"
import type { Row } from "../translations/target"
import { servedTranslations } from "../translations/store-reads"
import { translationTargetOf } from "../translations/targets"
import { pagesWholeInDesign } from "../storefront/layout-page-whole"

/**
 * The index gate for records (docs/24 C8, `lib/seo/locale-gate.ts`): which
 * of a kind's records are whole and approved in a language, and a record's
 * gated paths. A record kind is checked through the model that holds its
 * language rows, keyed by the record's own id; Medusa's own records
 * (product, category, collection) through their `translation` row and our
 * extension row (`core-translations.ts`). A blog archive or author page is
 * whole once its row is (a term's name; an author's row approved, their
 * name not translated) and it lists a live post served there: an archive
 * lists only posts open in its language, so one with none is no page there.
 * A content page is whole once its row is (its title) and its design page
 * is whole in the language (`pagesWholeInDesign`): its text is the design's.
 * A kind with neither is never whole: it stays closed until its checker is
 * added here.
 */
const RECORD_MODELS: Readonly<Record<string, TranslationModel>> = {
  [CATALOG_ENTITY_TYPES.page]: "content_entry",
  [CATALOG_ENTITY_TYPES.post]: "content_entry",
  [CATALOG_ENTITY_TYPES.landing]: "landing_page",
  [CATALOG_ENTITY_TYPES.brand]: "brand",
  [CATALOG_ENTITY_TYPES.post_category]: "content_term",
  [CATALOG_ENTITY_TYPES.post_tag]: "content_term",
  [CATALOG_ENTITY_TYPES.post_author]: "content_author",
}

/** The ids among `ids` of a blog archive or author with a live post served in `locale`. */
async function listingPostsIn(
  container: Pick<MedusaContainer, "resolve">,
  entityType: string,
  ids: readonly string[],
  locale: string
): Promise<Set<string>> {
  const scope = container as MedusaContainer
  const counts =
    entityType === CATALOG_ENTITY_TYPES.post_author
      ? await authorPostCounts(scope, ids, { live: true, locale })
      : await postCounts(scope, ids, { live: true, locale })
  return new Set(ids.filter((id) => (counts.get(id) ?? 0) > 0))
}

const BLOG_LISTINGS: ReadonlySet<string> = new Set([
  CATALOG_ENTITY_TYPES.post_category,
  CATALOG_ENTITY_TYPES.post_tag,
  CATALOG_ENTITY_TYPES.post_author,
])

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
  if (isCoreKind(entityType)) {
    return wholeCoreRecordsIn(container, entityType, ids, locale)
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
  if (entityType === CATALOG_ENTITY_TYPES.page && served.size > 0) {
    // A content page's text is its design's: whole there too, else closed (never its Turkish body)
    const designed = await pagesWholeInDesign(container, [...served.keys()], locale)
    return new Set([...served.keys()].filter((id) => designed.has(id)))
  }
  if (!BLOG_LISTINGS.has(entityType) || served.size === 0) {
    return new Set(served.keys())
  }
  const listing = await listingPostsIn(container, entityType, [...served.keys()], locale)
  return new Set([...served.keys()].filter((id) => listing.has(id)))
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

async function turnedOn(container: Pick<MedusaContainer, "resolve">): Promise<string[]> {
  const seo = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("seo")) as unknown as Pick<SeoSettings, "storefront_locales">
  return seo.storefront_locales
}

/**
 * The ids among `ids` whose pages exist in `locale` but for their address
 * (the caller reads that): all in Turkish; in another language those of a
 * kind it draws, the language turned on, whole there (K10). What the
 * storefront links in a language: a card of a record with no page there is
 * left out, never linked to a 404 or to Turkish.
 */
export async function openIn(
  container: Pick<MedusaContainer, "resolve">,
  entityType: string,
  ids: readonly string[],
  locale: string,
  drawn: Readonly<Record<string, readonly GatedKind[]>> = DRAWN_IN_LANGUAGE
): Promise<string[]> {
  if (locale === CATALOG_LOCALE || ids.length === 0) {
    return [...ids]
  }
  const languages = gatedLanguagesOf(await turnedOn(container), entityType, drawn)
  if (!languages.includes(locale)) {
    return []
  }
  const whole = await wholeRecordsIn(container, entityType, ids, locale)
  return ids.filter((id) => whole.has(id))
}

/**
 * Whether a live record's page exists in `locale` (K10): the gate open for
 * it there. A closed one is not found in that language, whatever its
 * registry holds; Turkish always exists.
 */
export async function isOpenRecord(
  container: Pick<MedusaContainer, "resolve">,
  owner: { entity_type: string; entity_id: string },
  locale: string
): Promise<boolean> {
  if (locale === CATALOG_LOCALE) {
    return true
  }
  return (await openPathIn(container, owner, locale)) !== null
}

/**
 * A record's registry path in `locale` while the gate holds its page open
 * there (K10), else null: what a link to it in that language may point at,
 * never a closed (404) page nor the Turkish one.
 */
export async function openPathIn(
  container: Pick<MedusaContainer, "resolve">,
  owner: { entity_type: string; entity_id: string },
  locale: string
): Promise<string | null> {
  const paths = await gatedPathsOf(container, owner, await turnedOn(container))
  return Object.hasOwn(paths, locale) ? (paths[locale] ?? null) : null
}
