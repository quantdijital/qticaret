import { z } from "@medusajs/framework/zod"
import { REFERENCE_DAYS } from "./price-reference"

/**
 * The marketplace's own sale and struck-through price on a listing the
 * product import adopted (walk defect 2; PR #690 review C1/O1), kept in
 * `marketplace_listing.marketplace_prices`, never inside `price_override`
 * (an older strict reader of the override would drop it whole).
 *
 * We do not know the listing's price history before the adoption, so the
 * marketplace's own struck-through price goes unchanged for
 * `REFERENCE_DAYS` from the adoption day while the sale price read with it
 * stands; then (or once that sale price changes) the pair is dropped for
 * good and the ten-day cap decides (Yönetmelik md. 14, `price-reference.ts`).
 * Written only by the import, from the marketplace's answer; never taken
 * from a request. Pure.
 */

/** Same bound as `PRICE_MAX_KURUS` (10,000,000 ₺), repeated to keep this file free of `stock-price`. */
const KEPT_MAX_KURUS = 1_000_000_000

/** A struck-through price above this many times the sale price is not kept (review D5). */
export const KEPT_LIST_MAX_RATIO = 10

const DAY_MS = 24 * 60 * 60 * 1000

const keptPricesSchema = z
  .object({
    sale: z.number().int().min(1).max(KEPT_MAX_KURUS),
    list: z.number().int().min(1).max(KEPT_MAX_KURUS),
    /** Turkey's day (`YYYY-MM-DD`) the import adopted the listing. */
    adopted_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict()

export type KeptPrices = z.infer<typeof keptPricesSchema>

/** The stored pair, well formed with its list price above its sale price; null otherwise. */
export function keptPricesOf(stored: unknown): KeptPrices | null {
  const parsed = keptPricesSchema.safeParse(stored)
  return parsed.success && parsed.data.list > parsed.data.sale ? parsed.data : null
}

/** Whole days the list price is still kept from `today` on (0: over). */
export function keptDaysLeft(kept: KeptPrices, today: string): number {
  const elapsed = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${kept.adopted_on}T00:00:00Z`)) / DAY_MS
  )
  if (!Number.isFinite(elapsed)) {
    return 0
  }
  return Math.max(0, Math.min(REFERENCE_DAYS, REFERENCE_DAYS - elapsed))
}

/**
 * What becomes of a stored pair today: `kept` while it applies, `expired`
 * past its days (or unreadable, or without its day), `price_changed` once
 * the listing's own sale price is not the one read with it; `none` when
 * nothing is stored. The last two are dropped for good.
 */
export type KeptFate = "none" | "kept" | "expired" | "price_changed"

export function keptFate(stored: unknown, fixedSale: number | null, today: string): KeptFate {
  if (stored === null || stored === undefined) {
    return "none"
  }
  const kept = keptPricesOf(stored)
  if (!kept || keptDaysLeft(kept, today) === 0) {
    return "expired"
  }
  return fixedSale === kept.sale ? "kept" : "price_changed"
}

/** The struck-through price to send today unchanged (no cap); null: the rule and the cap decide. */
export function keptListOf(
  stored: unknown,
  fixedSale: number | null,
  today: string
): number | null {
  const kept = keptPricesOf(stored)
  return kept && keptFate(stored, fixedSale, today) === "kept" ? kept.list : null
}

/** A list price read so far above the sale price that it is not kept (review D5). */
export const listPriceTooHigh = (sale: number, list: number | null | undefined): boolean =>
  typeof list === "number" && list > sale * KEPT_LIST_MAX_RATIO

/** The pair the import writes on adopting a listing; null when there is no discount to keep. */
export function keptPairFor(
  sale: number,
  list: number | null | undefined,
  adoptedOn: string
): KeptPrices | null {
  if (typeof list !== "number" || listPriceTooHigh(sale, list)) {
    return null
  }
  return keptPricesOf({ sale, list, adopted_on: adoptedOn })
}
