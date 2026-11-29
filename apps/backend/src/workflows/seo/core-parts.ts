import { isFilled } from "../../lib/translations"
import type { Row } from "../translations/target"

/**
 * The texts a record's page shows from its own child records (docs/24 C8,
 * K22): a product page's option titles and values. Medusa keeps their
 * translations under their own references (`product_option.title`,
 * `product_option_value.value`, the models' `.translatable()` fields) and its
 * Store API falls back to Turkish without a word, so a product is whole in a
 * language only when each of these the Turkish record fills is translated.
 */
export interface PartText {
  /** Medusa's `translation.reference` of the child record. */
  reference: string
  id: string
  field: string
  text: unknown
}

export interface CoreParts {
  /** The `query.graph` fields reading the children with the record. */
  fields: readonly string[]
  /** The child texts of one record read with `fields`. */
  collect: (source: Row) => PartText[]
}

const listOf = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : [])

/**
 * A product page's option titles and values, and its variants' titles (the
 * cart line and the picker name the chosen variant by its title): each one
 * the Turkish record fills needs its translation (K22).
 */
export const PRODUCT_OPTION_PARTS: CoreParts = {
  fields: [
    "options.id",
    "options.title",
    "options.values.id",
    "options.values.value",
    "variants.id",
    "variants.title",
  ],
  collect: (source) => [
    // A lone variant is never picked by name: its title (often the one Medusa set) doesn't count
    ...listOf(source["variants"])
      .filter((_, _index, all) => all.length > 1)
      .map((variant) => ({
        reference: "product_variant",
        id: variant.id,
        field: "title",
        text: variant["title"],
      })),
    ...listOf(source["options"]).flatMap((option) => [
      { reference: "product_option", id: option.id, field: "title", text: option["title"] },
      ...listOf(option["values"]).map((value) => ({
        reference: "product_option_value",
        id: value.id,
        field: "value",
        text: value["value"],
      })),
    ]),
  ],
}

/** The filled child texts of these records, record ids by reference. */
export function partIdsByReference(
  parts: CoreParts,
  sources: readonly Row[]
): Map<string, string[]> {
  const byReference = new Map<string, Set<string>>()
  for (const part of sources.flatMap(parts.collect)) {
    if (isFilled(part.text)) {
      const ids = byReference.get(part.reference) ?? new Set<string>()
      ids.add(part.id)
      byReference.set(part.reference, ids)
    }
  }
  return new Map([...byReference].map(([reference, ids]) => [reference, [...ids]]))
}

/** Whether each child text the Turkish record fills has its translation. */
export function partsWhole(
  parts: CoreParts,
  source: Row,
  translations: ReadonlyMap<string, ReadonlyMap<string, Record<string, unknown>>>
): boolean {
  return parts
    .collect(source)
    .every(
      (part) =>
        !isFilled(part.text) ||
        isFilled(translations.get(part.reference)?.get(part.id)?.[part.field])
    )
}
