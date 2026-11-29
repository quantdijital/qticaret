import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { isFilled, translationCompleteness, TRANSLATION_MODELS } from "../../lib/translations"
import type { TranslationModel } from "../../lib/translations"
import { CATALOG_EXTENSION_MODULE } from "../../modules/catalog-extension"
import { CATALOG_ENTITY_TYPES } from "../catalog/entity-paths"
import type { CoreParts } from "./core-parts"
import { PRODUCT_OPTION_PARTS, partIdsByReference, partsWhole } from "./core-parts"
import type { Row } from "../translations/target"
import { servedTranslations } from "../translations/store-reads"
import { hasTranslationTarget } from "../translations/targets"

/**
 * The index gate's check of Medusa's own records (docs/24 C8, adr/0089 §2):
 * a product, category or collection is whole in a language when Medusa's
 * `translation` row has each required field the Turkish record fills, and
 * our extension row (the rich description, adr/0055, adr/0075) is approved
 * and whole there. Medusa's Store API falls back to Turkish field by field
 * without a word (docs/24 §2.1), so this is read from the rows themselves.
 */

interface CoreKind {
  /** Medusa's `translation.reference` and the `query.graph` entity. */
  reference: string
  /** The fields a page shows: required where the Turkish record has them. */
  required: readonly string[]
  /** Our extension model; read through its link (`via`) or by the record's id column (`key`). */
  extension: { model: TranslationModel } & ({ via: string } | { key: string; list: string })
  /** Child records whose texts the page shows (K22): each filled one translated too. */
  parts?: CoreParts
}

export const CORE_KINDS: Readonly<Record<string, CoreKind>> = {
  [CATALOG_ENTITY_TYPES.product]: {
    reference: "product",
    required: ["title", "description"],
    extension: { model: "product_extension", via: "product_extension" },
    parts: PRODUCT_OPTION_PARTS,
  },
  [CATALOG_ENTITY_TYPES.category]: {
    reference: "product_category",
    required: ["name", "description"],
    extension: { model: "category_extension", key: "category_id", list: "listCategoryExtensions" },
  },
  [CATALOG_ENTITY_TYPES.collection]: {
    reference: "product_collection",
    required: ["title"],
    extension: { model: "collection_extension", via: "collection_extension" },
  },
}

export const isCoreKind = (entityType: string): boolean => Object.hasOwn(CORE_KINDS, entityType)

type Texts = Record<string, unknown>

/** Medusa's translations of these records in `locale`, by record id (`{ title: … }`). */
export async function coreTranslations(
  container: Pick<MedusaContainer, "resolve">,
  reference: string,
  ids: readonly string[],
  locale: string
): Promise<Map<string, Texts>> {
  if (ids.length === 0) {
    return new Map()
  }
  const service = container.resolve<{
    listTranslations: (
      filters: Record<string, unknown>,
      config: Record<string, unknown>
    ) => Promise<{ reference_id: string; translations: Texts | null }[]>
  }>(Modules.TRANSLATION)
  const rows = await service.listTranslations(
    { reference, reference_id: [...ids], locale_code: locale },
    { take: null, select: ["reference_id", "translations"] }
  )
  return new Map(rows.map((row) => [row.reference_id, row.translations ?? {}]))
}

/** Whether Medusa's translation has every required field its Turkish record fills. */
export function coreWhole(
  required: readonly string[],
  source: Texts,
  translation: Texts | undefined
): boolean {
  return (
    translation !== undefined &&
    required.every((field) => !isFilled(source[field]) || isFilled(translation[field]))
  )
}

/** The records' Turkish extension rows, by record id. */
async function extensionRows(
  container: Pick<MedusaContainer, "resolve">,
  kind: CoreKind,
  ids: readonly string[]
): Promise<Map<string, Row>> {
  const { extension } = kind
  if ("via" in extension) {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: kind.reference,
      fields: ["id", `${extension.via}.*`],
      filters: { id: [...ids] },
    })
    return new Map(
      (data as Row[]).flatMap((record) => {
        const row = record[extension.via] as Row | null | undefined
        return row ? [[record.id, row] as const] : []
      })
    )
  }
  const service = container.resolve<Record<string, unknown>>(CATALOG_EXTENSION_MODULE)
  const list = service[extension.list] as (
    filters: Record<string, unknown>,
    config: Record<string, unknown>
  ) => Promise<Row[]>
  const rows = await list.call(service, { [extension.key]: [...ids] }, { take: null })
  return new Map(rows.map((row) => [row[extension.key] as string, row]))
}

/**
 * The records among `ids` whose extension rows are whole in `locale`: none
 * kept, or one asking nothing (no required text in Turkish), or an
 * approved whole language row. A model whose language rows have no write
 * path yet (C4 part 2) passes only records asking nothing of it.
 */
export async function extensionsWhole(
  container: Pick<MedusaContainer, "resolve">,
  kind: CoreKind,
  ids: readonly string[],
  locale: string
): Promise<Set<string>> {
  const { model } = kind.extension
  const rows = await extensionRows(container, kind, ids)
  const spec = TRANSLATION_MODELS[model]
  const asking = [...rows].filter(
    ([, row]) => translationCompleteness(spec, row, null).required > 0
  )
  const served =
    asking.length > 0 && hasTranslationTarget(model)
      ? await servedTranslations(
          container,
          model,
          asking.map(([, row]) => row),
          locale
        )
      : new Map<string, Row>()
  const failing = new Set(asking.filter(([, row]) => !served.has(row.id)).map(([id]) => id))
  return new Set(ids.filter((id) => !failing.has(id)))
}

/** The ids among `ids` of a Medusa record kind whole in `locale` (`CORE_KINDS`). */
export async function wholeCoreRecordsIn(
  container: Pick<MedusaContainer, "resolve">,
  entityType: string,
  ids: readonly string[],
  locale: string
): Promise<Set<string>> {
  const kind = Object.hasOwn(CORE_KINDS, entityType) ? CORE_KINDS[entityType] : undefined
  if (!kind || ids.length === 0) {
    return new Set()
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data }, translations, extensions] = await Promise.all([
    query.graph({
      entity: kind.reference,
      fields: ["id", ...kind.required, ...(kind.parts?.fields ?? [])],
      filters: { id: [...ids] },
    }),
    coreTranslations(container, kind.reference, ids, locale),
    extensionsWhole(container, kind, ids, locale),
  ])
  const sources = data as Row[]
  const parts = kind.parts
  const partTranslations = parts
    ? await partTranslationsOf(container, parts, sources, locale)
    : null
  return new Set(
    sources
      .filter(
        (source) =>
          extensions.has(source.id) &&
          coreWhole(kind.required, source, translations.get(source.id)) &&
          (!parts || !partTranslations || partsWhole(parts, source, partTranslations))
      )
      .map((source) => source.id)
  )
}

/** Medusa's translations in `locale` of the records' filled child texts, by reference. */
async function partTranslationsOf(
  container: Pick<MedusaContainer, "resolve">,
  parts: CoreParts,
  sources: readonly Row[],
  locale: string
): Promise<Map<string, Map<string, Texts>>> {
  const byReference = [...partIdsByReference(parts, sources)]
  const read = await Promise.all(
    byReference.map(([reference, ids]) => coreTranslations(container, reference, ids, locale))
  )
  return new Map(byReference.map(([reference], index) => [reference, read[index]]))
}
