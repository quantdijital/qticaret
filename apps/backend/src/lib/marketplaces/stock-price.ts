import { createHash } from "node:crypto"
import { z } from "@medusajs/framework/zod"
import { pricePercentSchema, PRICE_ROUNDINGS } from "./listing-settings"
import type { ListingSettings, PriceRounding } from "./listing-settings"

/**
 * What a listing's stock and price are on a channel (T-P4, pazaryeri.md
 * §5): `sale = round(base × (1 + percent/100) + fixed)` from our lira price
 * in kuruş, the listing's own override over the channel's rule; the
 * quantity `min(maxStock, max(0, sellable − buffer))`. Pure: the workflow
 * reads the numbers, this decides.
 */

export interface PriceRule {
  percent: number
  /** Kuruş. */
  fixed: number
  rounding: PriceRounding
}

/**
 * The highest sale price sent, kuruş (10,000,000 ₺): a listing's own price
 * and the rule's outcome alike; above it the line is `price_out_of_range`
 * (review C2: the history's columns are numeric, never the limit).
 */
export const PRICE_MAX_KURUS = 1_000_000_000

/**
 * A listing's own values over its channel's (`marketplace_listing.
 * price_override`): any of the rule's parts, its buffer, or a fixed sale
 * price in kuruş that replaces the rule altogether.
 */
export const listingOverrideSchema = z
  .object({
    price_percent: pricePercentSchema.optional(),
    price_fixed: z.number().int().min(-1_000_000).max(10_000_000).optional(),
    price_rounding: z.enum(PRICE_ROUNDINGS).optional(),
    stock_buffer: z.number().int().min(0).max(100_000).optional(),
    sale_price: z.number().int().min(1).max(PRICE_MAX_KURUS).optional(),
  })
  .strict()

export type ListingOverride = z.infer<typeof listingOverrideSchema>

/**
 * The marketplace's own sale and struck-through price (kuruş) as the
 * product import read them on a listing it adopted (walk defect 2), kept
 * beside the override under `marketplace_prices`. Written only by the
 * import, never taken from a request; not part of the override the panel
 * reads and sends back.
 */
export const KEPT_PRICES_KEY = "marketplace_prices"

const keptPricesSchema = z
  .object({
    sale: z.number().int().min(1).max(PRICE_MAX_KURUS),
    list: z.number().int().min(1).max(PRICE_MAX_KURUS),
  })
  .strict()

export type KeptPrices = z.infer<typeof keptPricesSchema>

const storedObject = (stored: unknown): Record<string, unknown> =>
  typeof stored === "object" && stored !== null && !Array.isArray(stored)
    ? (stored as Record<string, unknown>)
    : {}

/** The kept pair; none unless its list price is above its sale price (a discount shown there). */
export function keptPricesOf(stored: unknown): KeptPrices | null {
  const parsed = keptPricesSchema.safeParse(storedObject(stored)[KEPT_PRICES_KEY])
  return parsed.success && parsed.data.list > parsed.data.sale ? parsed.data : null
}

/** The stored override, read leniently: anything unreadable is no override. */
export function listingOverrideOf(stored: unknown): ListingOverride {
  const own = Object.fromEntries(
    Object.entries(storedObject(stored)).filter(([key]) => key !== KEPT_PRICES_KEY)
  )
  const parsed = listingOverrideSchema.safeParse(own)
  return parsed.success ? parsed.data : {}
}

export interface ListingTerms {
  rule: PriceRule
  buffer: number
  /** A sale price the shop set for this listing (kuruş): no rule applies to it. */
  fixedSale: number | null
  /**
   * The marketplace's struck-through price kept by the import (kuruş),
   * while the fixed sale price is still the one read with it; null
   * otherwise (the rule and the ten-day cap decide the list price).
   */
  keptList: number | null
}

export function termsOf(
  settings: ListingSettings,
  override: ListingOverride,
  kept: KeptPrices | null = null
): ListingTerms {
  const fixedSale = override.sale_price ?? null
  return {
    rule: {
      percent: override.price_percent ?? settings.price_percent,
      fixed: override.price_fixed ?? settings.price_fixed,
      rounding: override.price_rounding ?? settings.price_rounding,
    },
    buffer: override.stock_buffer ?? settings.stock_buffer,
    fixedSale,
    keptList:
      kept !== null && fixedSale !== null && kept.sale === fixedSale && kept.list > fixedSale
        ? kept.list
        : null,
  }
}

/** Upward to the next whole lira, or the next ,90 / ,99; never down (the rule's margin stays). */
export function roundPrice(kurus: number, rounding: PriceRounding): number {
  const exact = Math.round(kurus)
  if (rounding === "none") {
    return exact
  }
  if (rounding === "whole") {
    return Math.ceil(exact / 100) * 100
  }
  const ending = rounding === "x90" ? 90 : 99
  const candidate = Math.floor(exact / 100) * 100 + ending
  return candidate >= exact ? candidate : candidate + 100
}

/**
 * The rule on a kuruş price; null when it comes to nothing (a price of
 * zero or less is never sent) or past `PRICE_MAX_KURUS`.
 */
export function applyPriceRule(base: number, rule: PriceRule): number | null {
  const ruled = roundPrice(base * (1 + rule.percent / 100) + rule.fixed, rule.rounding)
  return ruled > 0 && ruled <= PRICE_MAX_KURUS ? ruled : null
}

/** What the channel is told it has: the buffer held back, the marketplace's ceiling (a warning, not an error). */
export function channelQuantity(
  sellable: number,
  buffer: number,
  maxStock: number | null
): { quantity: number; clipped: boolean } {
  const free = Math.max(0, Math.floor(sellable) - buffer)
  if (maxStock !== null && free > maxStock) {
    return { quantity: maxStock, clipped: true }
  }
  return { quantity: free, clipped: false }
}

export interface StockPriceValues {
  quantity: number
  salePrice: number
  listPrice: number
  currency: string
}

/** What was sent, digested: an unchanged listing is not sent again (`stock_price_hash`). */
export function stockPriceHash(values: StockPriceValues): string {
  return createHash("sha256")
    .update(
      `${String(values.quantity)}|${String(values.salePrice)}|${String(values.listPrice)}|${values.currency}`
    )
    .digest("hex")
}

/** The listing statuses whose stock and price go to the channel (a paused one gets 0). */
export const STOCK_STATUSES = ["active", "pending_approval", "paused"] as const

/** The hash a listing keeps while a problem stops it: raised once, sent again when its values change. */
export const issueHash = (code: string) => `issue:${code}`

/** A sent line the marketplace refused: the same values are not sent again on their own. */
export const refusedHash = (hash: string | null) => `refused:${hash ?? ""}`
