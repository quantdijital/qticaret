/**
 * The region a cart moves to, or null to leave it (docs/24 D1-5): only a
 * cart that says its region and is in another one moves. A cart that does
 * not say (an older answer) is left as Medusa made it.
 */
export function regionMoveOf(current: string | null | undefined, wanted: string): string | null {
  return current && wanted && current !== wanted ? wanted : null
}

/**
 * Whether the checkout says its cart went to lira for a Turkish address
 * (docs/24 D1-5): on a page whose market is abroad, with the cart in lira.
 * Read from the server's cart each time, so the note stays while it holds.
 */
export function isLiraForTurkey(
  market: { international: boolean },
  cartCurrency: string | null | undefined
): boolean {
  return market.international && cartCurrency?.toLowerCase() === "try"
}
