import { fromMedusaAmount } from "../../lib/money/medusa"

type Amount = Parameters<typeof fromMedusaAmount>[0]

const kurus = (amount: Amount) => fromMedusaAmount(amount, { allowRounding: true })

/** What two records are compared on: the price, the regular price and the list that gave it. */
export interface ComparedPrice {
  amount: Amount
  original_amount: Amount
  price_list_id: string | null
}

/**
 * Whether a new price is the one last recorded (ADR-0023, docs/24 §3
 * D2-2): equal to the kuruş or cent, and from the same list. Such a price
 * is not written again: a daily rate run whose rounding lands on
 * yesterday's price adds no row.
 */
export const samePrice = (last: ComparedPrice | undefined, next: ComparedPrice): boolean =>
  last !== undefined &&
  kurus(last.amount) === kurus(next.amount) &&
  kurus(last.original_amount) === kurus(next.original_amount) &&
  last.price_list_id === next.price_list_id
