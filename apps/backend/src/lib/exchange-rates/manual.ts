import { convertedOrNull } from "./plan"
import type { ConversionTerms, PriceRow } from "./plan"

/** A price of the variant in the international currency: the base one (`run_id` null) or a run's kept one. */
export interface ForeignPrice {
  id: string
  amount: number
  run_id: string | null
}

/** What a hand-set price's change writes to one variant's prices in the currency. */
export interface ForeignPricePlan {
  /** Existing prices given a new amount (by id, amount only). */
  update: { id: string; amount: number }[]
  /** A base price to add: the variant had none. */
  create: number | null
  /** Prices to remove: a cleared hand-set price with no conversion to go back to (base or kept). */
  remove: string[]
}

export interface ForeignPriceFacts {
  /** The hand-set price (29.99), or null when it is cleared. */
  manual: number | null
  /** The variant's prices, its base lira price among them. */
  prices: readonly PriceRow[]
  /** Its prices in the international currency. */
  foreign: readonly ForeignPrice[]
  /** The newest run's terms: what the base price is converted with; null before any run. */
  last: ConversionTerms | null
  /** Each run's terms by id: what its kept price is converted with. */
  runs: ReadonlyMap<string, ConversionTerms>
}

/**
 * The prices a hand-set price's change writes at once (docs/24 §3 D2-1),
 * so neither the page nor a locked cart waits for tomorrow's run. Set,
 * the base price and every kept price of a live run take it. Cleared,
 * each goes back to its own run's conversion of the lira price; a base
 * price that has no conversion (no run yet, no lira price) is removed,
 * and so is a kept price without one (security review of PR #564, L2: a
 * locked cart would pay the old hand-set price): the variant is not sold
 * in that currency, as the run would leave it.
 */
export function foreignPricePlan(facts: ForeignPriceFacts): ForeignPricePlan {
  const target = (terms: ConversionTerms | null | undefined): number | null =>
    facts.manual ?? (terms ? convertedOrNull(facts.prices, terms) : null)
  const plan: ForeignPricePlan = { update: [], create: null, remove: [] }
  const bases = facts.foreign.filter((price) => price.run_id === null)
  const baseAmount = target(facts.last)
  if (baseAmount === null) {
    plan.remove.push(...bases.map((price) => price.id))
  } else if (bases.length === 0) {
    plan.create = baseAmount
  } else {
    for (const base of bases) {
      if (base.amount !== baseAmount) {
        plan.update.push({ id: base.id, amount: baseAmount })
      }
    }
  }
  for (const kept of facts.foreign) {
    if (kept.run_id === null) {
      continue
    }
    const amount = target(facts.runs.get(kept.run_id))
    if (amount === null) {
      plan.remove.push(kept.id)
    } else if (amount !== kept.amount) {
      plan.update.push({ id: kept.id, amount })
    }
  }
  return plan
}

/** The most a hand-set price may be, in cents: 10 million units, inside the column's integer. */
export const MAX_MANUAL_CENTS = 1_000_000_000
