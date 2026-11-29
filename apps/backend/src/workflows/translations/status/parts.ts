import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CORE_TRANSLATION_MODELS, translationCompleteness } from "../../../lib/translations"
import type {
  CoreTranslationReference,
  TranslationCompleteness,
  TranslationModel,
} from "../../../lib/translations"
import { methodOf, specOf } from "../target"
import type { Row } from "../target"
import { translationTargetOf } from "../targets"

type Container = Pick<MedusaContainer, "resolve">

/**
 * One store of a record's texts in a language (adr/0089 §3), measured for
 * many records at once: Medusa's translation of the core entity, or one of
 * our models' language rows. A record without the store's source (a
 * product with no extension row yet), or whose source has no required
 * field filled, needs nothing there: complete with nothing to count.
 */
export type TranslationPart = (
  container: Container,
  ids: readonly string[],
  locale: string
) => Promise<Map<string, TranslationCompleteness>>

const NOTHING_NEEDED: TranslationCompleteness = {
  required: 0,
  translated: 0,
  missing: [],
  complete: true,
}

/** A part's measure: nothing required is nothing missing, with or without a language row. */
const settled = (measure: TranslationCompleteness): TranslationCompleteness =>
  measure.required === 0 ? NOTHING_NEEDED : measure

const graph = async (
  container: Container,
  entity: string,
  fields: string[],
  filters: Record<string, unknown>
): Promise<Row[]> => {
  const { data } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity, fields, filters })
  return data as Row[]
}

/**
 * Medusa's own entity (`product`, `product_category`, …): its `translation`
 * row's map, which carries no review state (a person wrote it in the panel).
 */
export function corePart(reference: CoreTranslationReference, entity: string): TranslationPart {
  const spec = CORE_TRANSLATION_MODELS[reference]
  return async (container, ids, locale) => {
    const sources = await graph(container, entity, ["id", ...spec.fields], { id: [...ids] })
    const rows = await graph(container, "translation", ["id", "reference_id", "translations"], {
      reference,
      reference_id: [...ids],
      locale_code: locale,
    })
    const byId = new Map(
      rows.map((row) => [row["reference_id"] as string, row["translations"] as Row | null])
    )
    return new Map(
      sources.map((source) => {
        const values = byId.get(source.id)
        const row = values ? { ...values, translation_status: "approved" as const } : null
        return [source.id, settled(translationCompleteness(spec, source, row))]
      })
    )
  }
}

/**
 * Our model's language rows (adr/0089 §1). The record is the source row
 * itself unless `sourcesOf` maps each record to its source (a product to
 * its extension row); a record without one needs nothing here.
 */
export function rowPart(
  model: TranslationModel,
  sourcesOf?: (container: Container, ids: readonly string[]) => Promise<Map<string, string>>
): TranslationPart {
  return async (container, ids, locale) => {
    const target = translationTargetOf(model)
    const sourceOf = sourcesOf
      ? await sourcesOf(container, ids)
      : new Map(ids.map((id) => [id, id]))
    const sourceIds = [...new Set(sourceOf.values())]
    const list = methodOf(container, target, "list")
    const sources =
      sourceIds.length === 0 ? [] : ((await list({ id: sourceIds }, { take: null })) as Row[])
    const rows =
      sourceIds.length === 0
        ? []
        : ((await list({ source_id: sourceIds, locale }, { take: null })) as Row[])
    const sourceById = new Map(sources.map((source) => [source.id, source]))
    const rowBySource = new Map(rows.map((row) => [row["source_id"] as string, row]))
    const measured = new Map<string, TranslationCompleteness>()
    for (const id of ids) {
      const sourceId = sourceOf.get(id)
      const source = sourceId ? sourceById.get(sourceId) : undefined
      measured.set(
        id,
        source
          ? settled(
              translationCompleteness(
                specOf(target, source),
                source,
                rowBySource.get(source.id) ?? null
              )
            )
          : NOTHING_NEEDED
      )
    }
    return measured
  }
}

/** Each product's extension row (its own texts' source), where it has one. */
export async function productExtensionsOf(
  container: Container,
  ids: readonly string[]
): Promise<Map<string, string>> {
  const products = await graph(container, "product", ["id", "product_extension.id"], {
    id: [...ids],
  })
  const found = new Map<string, string>()
  for (const product of products) {
    const extension = product["product_extension"] as { id?: string } | null | undefined
    if (extension?.id) {
      found.set(product.id, extension.id)
    }
  }
  return found
}
