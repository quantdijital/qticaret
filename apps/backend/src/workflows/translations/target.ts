import type { MedusaContainer } from "@medusajs/framework/types"
import type { TranslationModel, TranslationModelSpec } from "../../lib/translations"
import { TRANSLATION_MODELS } from "../../lib/translations"

/** A stored row, as the module's list method returns it. */
export type Row = Record<string, unknown> & { id: string }

/**
 * How one of our models keeps its language rows (adr/0089): the module
 * and Medusa's plural for its methods (`listContentEntries`), the source
 * columns a new language row copies (non-null structure the row never
 * shows: a kind, a handle the unique index ignores), and how a language
 * write is cleaned into columns, derived ones included (a body's summary
 * and word count are the language's own).
 */
export interface TranslationTarget {
  model: TranslationModel
  module: string
  plural: string
  /** The error a missing source answers. */
  unknown: string
  carry: readonly string[]
  /** The fields this source's language row takes and needs (a content page's differ). */
  spec?: (source: Row) => TranslationModelSpec
  /**
   * The language row's columns from what the write sends: only the keys
   * sent (and what they derive) come back; cleaning errors are the
   * Turkish save's own.
   */
  prepare: (
    container: MedusaContainer,
    values: Record<string, unknown>,
    context: { source: Row; row: Row | null }
  ) => Promise<Record<string, unknown>>
}

export const specOf = (target: TranslationTarget, source: Row): TranslationModelSpec =>
  target.spec ? target.spec(source) : TRANSLATION_MODELS[target.model]

type Method = (...args: unknown[]) => Promise<unknown>

/** The module's generated method for the target's model (`list`, `create`, …). */
export function methodOf(
  container: Pick<MedusaContainer, "resolve">,
  target: TranslationTarget,
  verb: "list" | "create" | "update" | "delete"
): Method {
  const service = container.resolve<Record<string, Method>>(target.module)
  const name = `${verb}${target.plural}`
  const method = service[name]
  if (typeof method !== "function") {
    throw new Error(`${target.module} has no ${name}`)
  }
  return (...args: unknown[]) => method.apply(service, args)
}

/** The source row by its id: a language row is never a source. */
export async function sourceRowOf(
  container: Pick<MedusaContainer, "resolve">,
  target: TranslationTarget,
  id: string
): Promise<Row | null> {
  // The module's lists keep to source rows (`listSourceRowsOnly`)
  const rows = (await methodOf(container, target, "list")({ id }, { take: 1 })) as Row[]
  return rows[0] ?? null
}

/** The source's row in `locale`, or null. */
export async function languageRowOf(
  container: Pick<MedusaContainer, "resolve">,
  target: TranslationTarget,
  sourceId: string,
  locale: string
): Promise<Row | null> {
  const rows = (await methodOf(
    container,
    target,
    "list"
  )({ source_id: sourceId, locale }, { take: 1 })) as Row[]
  return rows[0] ?? null
}
