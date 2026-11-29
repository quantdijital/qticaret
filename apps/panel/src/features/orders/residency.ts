/** Where the backend keeps the buyer's declaration (`lib/international/residency.ts`). */
const RESIDENCY_KEY = "qt_residency"

export interface Residency {
  turkish_citizen: boolean
  resident_in_turkey: boolean
}

/**
 * The buyer's citizenship and residence declaration (docs/24 D1-6), asked
 * on a foreign-currency service cart and copied to its order; null when
 * the order has none (or a malformed one).
 */
export function residencyOf(
  metadata: Record<string, unknown> | null | undefined
): Residency | null {
  const kept = metadata?.[RESIDENCY_KEY]
  if (typeof kept !== "object" || kept === null) {
    return null
  }
  const { turkish_citizen: citizen, resident_in_turkey: resident } = kept as Record<string, unknown>
  return typeof citizen === "boolean" && typeof resident === "boolean"
    ? { turkish_citizen: citizen, resident_in_turkey: resident }
    : null
}
