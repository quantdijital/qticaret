/** The most a hand-set price may be, in cents (as the backend's `MAX_MANUAL_CENTS`). */
export const MAX_MANUAL_CENTS = 1_000_000_000

/**
 * A hand-set price as typed ("19,99", "19.99", "20") in whole cents, or
 * null when it is not a price above zero with at most two decimals.
 */
export function centsOf(text: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.trim())
  if (!match) {
    return null
  }
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"))
  return cents > 0 && cents <= MAX_MANUAL_CENTS ? cents : null
}

/** A Medusa amount (19.99) as the field shows it in Turkish ("19,99"). */
export const typedOf = (amount: number | null): string =>
  amount === null ? "" : amount.toFixed(2).replace(".", ",")

/** Whether the card is shown: the shop sells abroad, or a hand-set price is still stored. */
export const foreignPricesShown = (
  // Loose: a read that is not ours (an old backend) shows nothing
  data: { international_sales?: boolean; variants?: { manual: number | null }[] } | undefined
): boolean =>
  !!data?.variants &&
  (data.international_sales === true || data.variants.some((variant) => variant.manual !== null))
