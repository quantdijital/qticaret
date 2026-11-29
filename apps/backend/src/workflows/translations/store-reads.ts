import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { TRANSLATION_MODELS, translationCompleteness } from "../../lib/translations"
import type { TranslationModel } from "../../lib/translations"
import { methodOf, specOf } from "./target"
import type { Row } from "./target"
import { translationTargetOf } from "./targets"

/**
 * The Store API in another language (adr/0089 §6, docs/24 K10, K22): a
 * record exists there only with an approved row whose required fields
 * are all there; else it is not there at all (404 alone, left out of a
 * list). Its translated fields are the language's, null where the
 * language has none; Turkish text never stands in.
 */

type Projection = (row: Row) => Row

/**
 * The served rows of these sources in `locale`, by source id: approved
 * and complete only. `project` maps both sides before they are measured
 * (a list reads a body's kept summary, not the document).
 */
export async function servedTranslations(
  container: Pick<MedusaContainer, "resolve">,
  model: TranslationModel,
  sources: readonly Row[],
  locale: string,
  options: { select?: string[]; project?: Projection } = {}
): Promise<Map<string, Row>> {
  if (sources.length === 0) {
    return new Map()
  }
  const target = translationTargetOf(model)
  const rows = (await methodOf(
    container,
    target,
    "list"
  )(
    { source_id: sources.map((source) => source.id), locale, translation_status: "approved" },
    { take: null, ...(options.select ? { select: ["id", "source_id", ...options.select] } : {}) }
  )) as Row[]
  const bySource = new Map(rows.map((row) => [row["source_id"] as string, row]))
  const project = options.project ?? ((row: Row) => row)
  const served = new Map<string, Row>()
  for (const source of sources) {
    const row = bySource.get(source.id)
    if (!row) {
      continue
    }
    const { complete } = translationCompleteness(
      specOf(target, source),
      project(source),
      project(row)
    )
    if (complete) {
      served.set(source.id, row)
    }
  }
  return served
}

/** One record's served row in `locale`, or 404 as if the record were not there. */
export async function servedTranslation(
  container: Pick<MedusaContainer, "resolve">,
  model: TranslationModel,
  source: Row,
  locale: string,
  options: { select?: string[]; project?: Projection } = {}
): Promise<Row> {
  const row = (await servedTranslations(container, model, [source], locale, options)).get(source.id)
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, translationTargetOf(model).unknown)
  }
  return row
}

/**
 * The source record in the language: its translated fields (and the ones
 * they derive, `also`) taken from the language row, null where it has
 * none; every other field the source's.
 */
export function inLanguage<T extends object>(
  model: TranslationModel,
  source: T,
  row: Row,
  also: readonly string[] = []
): T {
  // Every field the model translates, also those a kind does not take (a page's body): never the source's
  const fields = [...TRANSLATION_MODELS[model].fields, ...also]
  return {
    ...source,
    ...Object.fromEntries(fields.map((field) => [field, row[field] ?? null])),
  }
}

/**
 * The source in the language where a page stands without it (an author's
 * bio, a picture's alt): the served row's fields, else every translated
 * field null. The Turkish text never stands in (K22).
 */
export function inLanguageOrBlank<T extends object>(
  model: TranslationModel,
  source: T,
  row: Row | undefined
): T {
  return inLanguage(model, source, row ?? { id: "" })
}

/**
 * The source ids with an approved row in `locale` (a list's first cut,
 * before paging; completeness is measured again on the page).
 */
export async function approvedSourceIds(
  container: Pick<MedusaContainer, "resolve">,
  model: TranslationModel,
  locale: string
): Promise<string[]> {
  const target = translationTargetOf(model)
  const rows = (await methodOf(
    container,
    target,
    "list"
  )(
    { locale, translation_status: "approved" },
    { take: null, select: ["id", "source_id"] }
  )) as Row[]
  return rows.map((row) => row["source_id"] as string)
}
