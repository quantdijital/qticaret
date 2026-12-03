/**
 * "Kredi azalınca haber ver": when the platform's credits left (the
 * month's grant and bought ones together) count as low, and when as none.
 * Pure, so the rule is tested without a wallet; the warning itself
 * (once per crossing per period) is `workflows/ai/credit-alert.ts`.
 */

/** Below this share of the month's grant the credits are low… */
export const LOW_CREDIT_SHARE = 0.2
/** …or below this many, whichever is larger. */
export const LOW_CREDIT_FLOOR = 50

export type CreditLevel = "ok" | "low" | "empty"

/** The wallet as the warning reads it: what is left, the month's grant (when told) and its period. */
export interface CreditWallet {
  plan: { remaining: number; renews_on: string; granted?: number | undefined }
  purchased: { remaining: number }
}

/**
 * The threshold: the owner's own, or the larger of 20% of the month's
 * grant (rounded up) and 50. A control plane that does not send the grant
 * leaves the floor alone.
 */
export function lowCreditThreshold(
  granted: number | undefined,
  own: number | null | undefined
): number {
  if (typeof own === "number" && own > 0) {
    return own
  }
  const share = granted === undefined ? 0 : Math.ceil(granted * LOW_CREDIT_SHARE)
  return Math.max(share, LOW_CREDIT_FLOOR)
}

export const creditsLeft = (wallet: CreditWallet): number =>
  wallet.plan.remaining + wallet.purchased.remaining

/** None left, below the threshold, or fine. */
export function creditLevelOf(left: number, threshold: number): CreditLevel {
  if (left <= 0) {
    return "empty"
  }
  return left < threshold ? "low" : "ok"
}
