import type { MedusaContainer } from "@medusajs/framework/types"
import { languageSerpTitle, turkishLeftovers } from "../../../lib/seo/advisor"
import type { LanguageFacts, PageKind } from "../../../lib/seo/advisor"
import { enabledLanguages } from "../../../lib/seo/locale-gate"
import { translationCompleteness } from "../../../lib/translations"
import { URL_REGISTRY_MODULE } from "../../../modules/url-registry"
import type UrlRegistryModuleService from "../../../modules/url-registry/service"
import { CATALOG_ENTITY_TYPES } from "../../catalog/entity-paths"
import { languageRowOf, methodOf, sourceRowOf, specOf } from "../../translations/target"
import type { Row } from "../../translations/target"
import { translationTargetOf } from "../../translations/targets"
import { recordModelOf } from "../locale-gate"
import { shopOf } from "../payload-sources"

/**
 * The advisor's facts of a page in each language the shop turned on
 * besides Turkish (docs/14 §3.11, docs/24 C8): whether its language row is
 * whole and approved, its address there, its title there, the other
 * records of its kind with that title in the language (never across
 * languages) and the Turkish words left in its texts (K22). Undefined on
 * a Turkish-only shop: its facts, and so its scores, stay as they were.
 */

const OWNER_TYPES: Record<PageKind, string> = {
  product: CATALOG_ENTITY_TYPES.product,
  category: CATALOG_ENTITY_TYPES.category,
  collection: CATALOG_ENTITY_TYPES.collection,
  brand: CATALOG_ENTITY_TYPES.brand,
  page: CATALOG_ENTITY_TYPES.page,
  post: CATALOG_ENTITY_TYPES.post,
  landing: CATALOG_ENTITY_TYPES.landing,
}

/** The field naming a language row (a brand's name, an entry's title). */
const TITLE_FIELDS: Readonly<Record<string, string>> = {
  content_entry: "title",
  landing_page: "title",
  brand: "name",
}

/** Every text string of a value: a plain field, or a rich document's `text` leaves. */
export function textsOf(value: unknown): string[] {
  if (typeof value === "string") {
    return [value]
  }
  if (Array.isArray(value)) {
    return value.flatMap(textsOf)
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) =>
      key === "text" || key === "content" || key === "attrs" ? textsOf(child) : []
    )
  }
  return []
}

async function oneLanguage(
  container: MedusaContainer,
  owner: { entity_type: string; entity_id: string },
  locale: string,
  shop: string
): Promise<LanguageFacts> {
  const registry = container.resolve<UrlRegistryModuleService>(URL_REGISTRY_MODULE)
  const [path] = await registry.listUrlEntries(
    { locale, entity_type: owner.entity_type, entity_id: owner.entity_id, status: "active" },
    { select: ["id"], take: 1 }
  )
  const none = { locale, hasPath: Boolean(path), title: null, duplicateTitles: 0, turkishWords: [] }
  const model = recordModelOf(owner.entity_type)
  if (!model) {
    return { ...none, translated: null }
  }
  const target = translationTargetOf(model)
  const [source, row] = await Promise.all([
    sourceRowOf(container, target, owner.entity_id),
    languageRowOf(container, target, owner.entity_id, locale),
  ])
  const translated = row
    ? translationCompleteness(specOf(target, source ?? { id: owner.entity_id }), source, row)
        .complete
    : false
  const field = TITLE_FIELDS[model] ?? "title"
  const title = typeof row?.[field] === "string" && row[field] !== "" ? row[field] : null
  if (!row || title === null) {
    return { ...none, translated }
  }
  // The same title in the language among the kind's other approved rows
  const twins = (await methodOf(
    container,
    target,
    "list"
  )(
    { locale, translation_status: "approved", [field]: title },
    { select: ["id", "source_id"] }
  )) as Row[]
  // Only the fields the language row translates: the rest are its bookkeeping
  const texts = specOf(target, source ?? row).fields.flatMap((key) => textsOf(row[key]))
  return {
    locale,
    translated,
    hasPath: Boolean(path),
    title,
    serpTitle: languageSerpTitle(title, shop),
    duplicateTitles: twins.filter((twin) => twin["source_id"] !== owner.entity_id).length,
    turkishWords: turkishLeftovers(texts),
  }
}

export async function languageFacts(
  container: MedusaContainer,
  kind: PageKind,
  id: string
): Promise<LanguageFacts[] | undefined> {
  const shop = await shopOf(container)
  const locales = enabledLanguages(shop.locales)
  if (locales.length === 0) {
    return undefined
  }
  const owner = { entity_type: OWNER_TYPES[kind], entity_id: id }
  return Promise.all(locales.map((locale) => oneLanguage(container, owner, locale, shop.name)))
}
