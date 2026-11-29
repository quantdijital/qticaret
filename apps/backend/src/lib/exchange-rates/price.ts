import type { PriceRounding } from "../../modules/platform-settings/sections/international"

/**
 * A lira price in the international currency (docs/24 §3 D1-2, §5 row 12):
 * the TRY price divided by the TCMB rate (lira per unit), the margin added,
 * then rounded as the shop chose. Exact decimal arithmetic in whole cents
 * (BigInt): a price is never off by a float's last digit.
 *
 * Rounding never lowers a price below the converted one:
 * - `none`: half-up to the cent;
 * - `whole`: up to the next whole unit (12.01 → 13, 12.00 → 12);
 * - `ninety_nine`: to x.99 of the same unit (12.00 → 12.99, 12.40 → 12.99).
 *
 * Throws for a missing, zero or negative rate or price, and for a result
 * of zero: a price is never written as nothing.
 */
export function convertPrice(
  tryAmount: number | string,
  rate: string,
  marginPercent: number,
  rounding: PriceRounding
): number {
  const liraUnits = decimalUnits(String(tryAmount), AMOUNT_SCALE, "amount")
  const rateUnits = decimalUnits(rate, RATE_SCALE, "rate")
  if (liraUnits <= 0n) {
    throw new RangeError("exchange_rates.amount_invalid")
  }
  if (rateUnits <= 0n) {
    throw new RangeError("exchange_rates.rate_invalid")
  }
  if (!Number.isFinite(marginPercent) || marginPercent < 0 || marginPercent > 100) {
    throw new RangeError("exchange_rates.margin_invalid")
  }
  // Margin in hundredths of a percent: 2.5 % → 250 of 10 000
  const marginBps = BigInt(Math.round(marginPercent * 100))
  // cents = lira × 100 / rate × (1 + margin), both read as whole units of their scale
  const numerator = liraUnits * 10n ** BigInt(RATE_SCALE + 2 - AMOUNT_SCALE) * (10_000n + marginBps)
  const denominator = rateUnits * 10_000n
  const cents = roundCents(numerator, denominator, rounding)
  if (cents <= 0n) {
    throw new RangeError("exchange_rates.price_zero")
  }
  return Number(cents) / 100
}

/** Rates are kept to six decimals: the TCMB publishes four. */
export const RATE_SCALE = 6

/** A Medusa amount is read to four decimals (a lira price has two). */
const AMOUNT_SCALE = 4

function roundCents(numerator: bigint, denominator: bigint, rounding: PriceRounding): bigint {
  // Half-up to the cent first: what `none` keeps and the others start from
  const nearest = (numerator * 2n + denominator) / (denominator * 2n)
  if (rounding === "none") {
    return nearest
  }
  if (rounding === "whole") {
    // Up from the exact value: 12.001 is 13, 12.00 stays 12
    const exactUp = (numerator + denominator - 1n) / denominator
    return ((exactUp + 99n) / 100n) * 100n
  }
  return (nearest / 100n) * 100n + 99n
}

/** A positive decimal string as whole units of 10^-scale; more digits than `scale` refused. */
export function decimalUnits(value: string, scale: number, what: string): bigint {
  const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(value.trim())
  if (!match) {
    throw new RangeError(`exchange_rates.${what}_invalid`)
  }
  const whole = match[1] ?? "0"
  const fraction = (match[2] ?? "").replace(/0+$/, "")
  if (fraction.length > scale) {
    throw new RangeError(`exchange_rates.${what}_invalid`)
  }
  return BigInt(whole + fraction.padEnd(scale, "0"))
}
