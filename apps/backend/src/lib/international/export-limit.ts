import { MathBN } from "@medusajs/framework/utils"
import type { MedusaAmount } from "../money"

/**
 * Micro-export's per-shipment limits (docs/24 D2-5, docs/26 §9): an ETGB
 * covers a shipment worth up to 30.000 € and weighing up to 600 kg gross
 * (RG 03.01.2026/33126). Fixed by law, not a shop setting; the shop's
 * setting (`international.etgb_limit_warning`) only says whether the cart
 * warns. A warning only: nothing is refused.
 */
export const ETGB_LIMIT = { value_eur: 30_000, weight_kg: 600 } as const

/** A cart line as the check reads it: units, and the variant's weight, else the product's. */
export interface ExportLimitLine {
  quantity: number
  weight: number | null
}

/** Lira per one unit of a currency, as the stored rate wrote it (a decimal string). */
export type LiraRate = string | null

export interface ExportLimitFacts {
  /** The cart's currency, lower case. */
  currency: string
  /** The goods' value in the cart's currency (Medusa's amount: lira-style decimal). */
  value: MedusaAmount
  /** Lira per unit of the cart's currency; not read for a euro cart. */
  currencyRate: LiraRate
  /** Lira per euro; not read for a euro cart. */
  euroRate: LiraRate
  lines: readonly ExportLimitLine[]
  /** The shop's weight unit (Settings > Store). */
  weightUnit: "g" | "kg"
}

export interface ExportLimitCheck {
  /** Over 30.000 €; false when the value could not be put in euros (no rate). */
  over_value: boolean
  /** Over 600 kg by the lines that have a weight; false when none has one. */
  over_weight: boolean
  /** Either: the storefront's one flag. */
  exceeded: boolean
}

const RATE = /^\d+(\.\d+)?$/

/** A stored rate usable as a divisor: a plain decimal above zero; anything else none. */
const usableRate = (rate: LiraRate): string | null =>
  typeof rate === "string" && RATE.test(rate) && MathBN.gt(rate, 0) ? rate : null

/**
 * The goods' value in euros: as it is for a euro cart; through lira for
 * another (value × its rate ÷ the euro's rate, the TCMB's cross rate).
 * Null without both rates: the value is not weighed.
 */
export function valueInEuros(facts: ExportLimitFacts): ReturnType<typeof MathBN.convert> | null {
  const value = MathBN.convert(facts.value)
  if (facts.currency === "eur") {
    return value
  }
  const own = usableRate(facts.currencyRate)
  const euro = usableRate(facts.euroRate)
  if (!own || !euro) {
    return null
  }
  return MathBN.div(MathBN.mult(value, own), euro)
}

// A weight: a number above zero. Anything else is a line without one (adr/0054: optional)
const usable = (value: number | null): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0

/** The lines' gross weight in kilograms, from the lines that have a weight; 0 when none has. */
export function weightInKilograms(lines: readonly ExportLimitLine[], unit: "g" | "kg"): number {
  const total = lines.reduce(
    (sum, line) =>
      usable(line.weight) && line.quantity > 0 ? sum + line.weight * line.quantity : sum,
    0
  )
  return unit === "g" ? total / 1000 : total
}

/** Whether the cart's shipment passes micro-export's limits (docs/24 D2-5). */
export function exportLimitOf(facts: ExportLimitFacts): ExportLimitCheck {
  const euros = valueInEuros(facts)
  const overValue = euros !== null && MathBN.gt(euros, ETGB_LIMIT.value_eur)
  const overWeight = weightInKilograms(facts.lines, facts.weightUnit) > ETGB_LIMIT.weight_kg
  return { over_value: overValue, over_weight: overWeight, exceeded: overValue || overWeight }
}

/** The answer for a cart the check does not weigh (a lira cart, the setting off). */
export const WITHIN_LIMIT: ExportLimitCheck = {
  over_value: false,
  over_weight: false,
  exceeded: false,
}
