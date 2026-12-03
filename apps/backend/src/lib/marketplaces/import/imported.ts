import type { RemoteVariant } from "./types"

/**
 * A remote group an earlier import of this channel made a product of
 * (`metadata.marketplace_import`, walk defect 3): that product and its
 * variants' option values, so a rescan tells a known keyless variant from
 * one added on the marketplace since (PR #690 review D3). Pure.
 */
export interface ImportedGroup {
  product_id: string
  /** Each of our variants' options, title → value. */
  options: readonly Readonly<Record<string, string>>[]
}

const norm = (value: string) => value.trim().toLocaleLowerCase("tr-TR")

/** Options as compared: titles and values trimmed, any case, in title order. */
const optionsKey = (options: Readonly<Record<string, string>>): string =>
  JSON.stringify(
    Object.entries(options)
      .map(([title, value]) => [norm(title), norm(value)])
      .sort(([a], [b]) => (a ?? "").localeCompare(b ?? ""))
  )

/**
 * What a rescan says of a group made before whose variants are linked or
 * keyless: `already_imported` while each keyless one is a variant our
 * product has (same option values); `partial_match` once one is not (a
 * variant added there since: the shop decides, it is not hidden).
 */
export function importedVerdict(
  group: ImportedGroup,
  keyless: readonly Pick<RemoteVariant, "options">[]
): "already_imported" | "partial_match" {
  const ours = new Set(group.options.map(optionsKey))
  return keyless.every((variant) => ours.has(optionsKey(variant.options)))
    ? "already_imported"
    : "partial_match"
}
