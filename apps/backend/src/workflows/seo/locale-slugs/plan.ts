import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ValidationError } from "../../../lib/errors"
import { logger } from "../../../lib/logging"
import { isValidSlug } from "../../../lib/seo"
import { CATALOG_LOCALE, isStorefrontLocale } from "../../../lib/seo/locales"
import {
  landingPathIn,
  recordPathIn,
  slugOfPath,
  startsInReservedRootIn,
} from "../../../lib/seo/locale-paths"
import type { LocaleUrlStyles } from "../../../lib/seo/locale-paths"
import { CONTENT_MODULE } from "../../../modules/content"
import type ContentModuleService from "../../../modules/content/service"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type { SeoSettings } from "../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import type UrlRegistryModuleService from "../../../modules/url-registry/service"
import type { UrlOwner } from "../../../modules/url-registry/validation"
import { CATALOG_ENTITY_TYPES } from "../../catalog/entity-paths"
import type { Wanted } from "../../catalog/entity-paths"
import { ownerState } from "../redirects/owners"

/**
 * Where a record's slug in another language takes it (docs/24 §3 C3): its
 * path there, and the paths that carry it (a category's subtree in the
 * prefixed and nested styles, the landing pages below), each moved within
 * that language. Read only; the claim is the workflow's.
 */

export interface LocaleSlugInput extends UrlOwner {
  locale: string
  slug: string
}

/** A language a record's slug can be set in: one of the storefront's, not the default. */
export function assertTranslatedLocale(locale: string): void {
  if (!isStorefrontLocale(locale) || locale === CATALOG_LOCALE) {
    throw new ValidationError("seo.locale_slug_unsupported", { field: "locale" })
  }
}

export function assertSlug(slug: string): void {
  if (!isValidSlug(slug)) {
    throw new ValidationError("seo.slug_invalid", { field: "slug" })
  }
}

async function urlStyles(container: MedusaContainer): Promise<LocaleUrlStyles> {
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  return ((await settings.getSection("seo")) as unknown as SeoSettings).url_style
}

/** The records' active paths in `locale`, by id. */
export async function activePathsIn(
  container: MedusaContainer,
  locale: string,
  entityType: string,
  ids: string[] | null
): Promise<Map<string, string>> {
  if (ids?.length === 0) {
    return new Map()
  }
  const entries = await container
    .resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
    .listUrlEntries(
      { locale, entity_type: entityType, status: "active", ...(ids ? { entity_id: ids } : {}) },
      { select: ["entity_id", "path"] }
    )
  return new Map(entries.map((entry) => [entry.entity_id, entry.path]))
}

/** A live record's old path keeps a 301; one never public gives it up (as Turkish, entity-paths.ts). */
async function replacedFor(
  container: MedusaContainer,
  owner: UrlOwner
): Promise<NonNullable<Wanted["replaced"]>> {
  return (await ownerState(container, owner)).kind === "live" ? "reserve" : "free"
}

const ownerOf = ({ entity_type, entity_id }: UrlOwner): UrlOwner => ({ entity_type, entity_id })

async function wantedFor(container: MedusaContainer, owner: UrlOwner, path: string) {
  const replaced = await replacedFor(container, owner)
  return { ...ownerOf(owner), path, accepted: [path], replaced }
}

interface CategoryRow {
  id: string
  mpath?: string | null
}

// `mpath` lists the category's ancestors' IDs and its own, root first
const chainOf = (category: CategoryRow): string[] => (category.mpath ?? category.id).split(".")

/** Every category, and the ones with a path in `locale`. */
async function categoryTree(container: MedusaContainer, locale: string) {
  const { data } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity: "product_category", fields: ["id", "mpath"] })
  const rows = data as CategoryRow[]
  const paths = await activePathsIn(container, locale, CATALOG_ENTITY_TYPES.category, null)
  return { rows, paths }
}

const parentMissing = () => new ValidationError("seo.locale_parent_missing", { field: "slug" })

/** A category's path from the slugs of its chain; null when one of them has none in the language. */
function categoryPathFrom(
  locale: string,
  chain: string[],
  slugOf: (id: string) => string | undefined,
  styles: LocaleUrlStyles
): string | null {
  const own = chain.at(-1)
  const slugs = (styles.category === "flat" && own ? [own] : chain).map(slugOf)
  if (slugs.some((slug) => slug === undefined)) {
    return null
  }
  return recordPathIn(locale, CATALOG_ENTITY_TYPES.category, slugs as string[], styles)
}

/** The landing pages on `categoryIds` that have a path in `locale`, on their categories' new paths. */
async function landingsOn(
  container: MedusaContainer,
  locale: string,
  categoryPaths: Map<string, string>
): Promise<Wanted[]> {
  const ids = [...categoryPaths.keys()]
  if (ids.length === 0) {
    return []
  }
  const landings = await container
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listLandingPages({ category_id: ids }, { select: ["id", "category_id"] })
  const held = await activePathsIn(
    container,
    locale,
    CATALOG_ENTITY_TYPES.landing,
    landings.map(({ id }) => id)
  )
  const wanted: Wanted[] = []
  for (const landing of landings) {
    const current = held.get(landing.id)
    const base = categoryPaths.get(landing.category_id)
    if (current && base) {
      const owner = { entity_type: CATALOG_ENTITY_TYPES.landing, entity_id: landing.id }
      wanted.push(await wantedFor(container, owner, landingPathIn(base, slugOfPath(current))))
    }
  }
  return wanted
}

/**
 * A category's new path and those it carries: its descendants that have a
 * path in the language (not in the flat style) and the landing pages on
 * any of them. Every ancestor needs a path there first.
 */
async function categoryPlan(
  container: MedusaContainer,
  input: LocaleSlugInput,
  styles: LocaleUrlStyles
): Promise<Wanted[]> {
  const { locale, entity_id: id, slug } = input
  const { rows, paths } = await categoryTree(container, locale)
  const self = rows.find((row) => row.id === id)
  if (!self) {
    throw new ValidationError("seo.entity_unknown", { field: "entity_id" })
  }
  const slugOf = (each: string): string | undefined => {
    if (each === id) {
      return slug
    }
    const path = paths.get(each)
    return path === undefined ? undefined : slugOfPath(path)
  }
  const path = categoryPathFrom(locale, chainOf(self), slugOf, styles)
  if (path === null) {
    throw parentMissing()
  }
  // A tree under a kept root (`/cart/x`, `/product/x`) would sit under the storefront's page
  if (styles.category === "nested" && startsInReservedRootIn(locale, path)) {
    throw new ValidationError("seo.path_reserved", { field: "slug" })
  }
  const moved = new Map([[id, path]])
  if (styles.category !== "flat") {
    for (const row of rows) {
      const chain = chainOf(row)
      if (row.id === id || !chain.includes(id) || !paths.has(row.id)) {
        continue
      }
      const below = categoryPathFrom(locale, chain, slugOf, styles)
      if (below === null) {
        logger.warn({ event: "seo.locale_path_skipped", categoryId: row.id, locale })
        continue
      }
      moved.set(row.id, below)
    }
  }
  const wanted: Wanted[] = []
  for (const [category, next] of moved) {
    const owner = { entity_type: CATALOG_ENTITY_TYPES.category, entity_id: category }
    wanted.push(await wantedFor(container, owner, next))
  }
  return [...wanted, ...(await landingsOn(container, locale, moved))]
}

async function landingPlan(container: MedusaContainer, input: LocaleSlugInput): Promise<Wanted[]> {
  const [landing] = await container
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listLandingPages({ id: input.entity_id }, { select: ["id", "category_id"], take: 1 })
  if (!landing) {
    throw new ValidationError("seo.entity_unknown", { field: "entity_id" })
  }
  const base = (
    await activePathsIn(container, input.locale, CATALOG_ENTITY_TYPES.category, [
      landing.category_id,
    ])
  ).get(landing.category_id)
  if (!base) {
    throw parentMissing()
  }
  return [await wantedFor(container, ownerOf(input), landingPathIn(base, input.slug))]
}

/** The paths a record's slug in `locale` asks for, the record's own first. */
export async function planLocaleSlug(
  container: MedusaContainer,
  input: LocaleSlugInput
): Promise<Wanted[]> {
  assertTranslatedLocale(input.locale)
  assertSlug(input.slug)
  if (input.entity_type === CATALOG_ENTITY_TYPES.landing) {
    return landingPlan(container, input)
  }
  const styles = await urlStyles(container)
  if (input.entity_type === CATALOG_ENTITY_TYPES.category) {
    return categoryPlan(container, input, styles)
  }
  const path = recordPathIn(input.locale, input.entity_type, [input.slug], styles)
  if (path === null) {
    throw new ValidationError("seo.entity_type_invalid", { field: "entity_type" })
  }
  return [await wantedFor(container, ownerOf(input), path)]
}

/**
 * Whether taking a record's path away in `locale` would strand others:
 * a category's descendants (prefixed and nested styles) or landing pages
 * that have a path built on it there.
 */
export async function carriesOthers(
  container: MedusaContainer,
  owner: UrlOwner,
  locale: string
): Promise<boolean> {
  if (owner.entity_type !== CATALOG_ENTITY_TYPES.category) {
    return false
  }
  const styles = await urlStyles(container)
  const { rows, paths } = await categoryTree(container, locale)
  const below = rows.filter(
    (row) => row.id !== owner.entity_id && chainOf(row).includes(owner.entity_id)
  )
  if (styles.category !== "flat" && below.some((row) => paths.has(row.id))) {
    return true
  }
  const landings = await container
    .resolve<ContentModuleService>(CONTENT_MODULE)
    .listLandingPages({ category_id: owner.entity_id }, { select: ["id"] })
  const held = await activePathsIn(
    container,
    locale,
    CATALOG_ENTITY_TYPES.landing,
    landings.map(({ id }) => id)
  )
  return held.size > 0
}
