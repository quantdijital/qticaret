import { z } from "@medusajs/framework/zod"
import { fromMedusaAmount, toMedusaAmount } from "../../../../lib/money"
import type { Kurus } from "../../../../lib/money"
import { baseTryOf, nextPrices, pricesOf } from "../../../catalog/prices"
import type { PriceRow } from "../../../catalog/prices"
import { nextKurus } from "../../../catalog/bulk-edit/plan"
import { MAX_AMOUNT } from "../../../catalog/bulk-edit/change"
import { netOfGross, vatBps } from "../../../../lib/wholesale/money"

/**
 * A price change worked out on the server (adr/0093 Ek 2026-12-04;
 * golden rule 5): the model names a rule, never a price list. Pure: the
 * base TRY price of each variant as the bulk edit reads it, the rule in
 * kuruş (the bulk edit's own `nextKurus`), then the rounding. A rise of
 * more than 300% or a fall of more than 90% is refused, and no price
 * goes below one kuruş.
 */

export const MIN_PRICE_PERCENT = -90
export const MAX_PRICE_PERCENT = 300

export const PriceRule = z
  .object({
    mode: z
      .enum(["percent", "amount", "set"])
      .describe(
        "percent: by a percent (negative lowers); amount: by lira; set: to a price in lira."
      ),
    value: z.number().multipleOf(0.01),
  })
  .strict()
  .refine(({ mode, value }) =>
    mode === "set"
      ? value >= 0.01 && value <= MAX_AMOUNT
      : mode === "percent"
        ? value !== 0 && value >= MIN_PRICE_PERCENT && value <= MAX_PRICE_PERCENT
        : value !== 0 && Math.abs(value) <= 1_000_000
  )
export type PriceRule = z.infer<typeof PriceRule>

export const ROUNDINGS = ["none", "whole", "90", "99"] as const
export type Rounding = (typeof ROUNDINGS)[number]

/** A price in kuruş rounded: to whole lira (half up), or down to the lira and ,90 / ,99. */
export function rounded(amount: Kurus, rounding: Rounding): Kurus {
  if (rounding === "none") {
    return amount
  }
  if (rounding === "whole") {
    return (Math.round(amount / 100) * 100) as Kurus
  }
  const cents = rounding === "90" ? 90 : 99
  const floor = Math.floor(amount / 100) * 100 + cents
  // Below the price's own lira, the ending goes on the lira under it, never above the rule
  return (floor <= amount ? floor : floor - 100) as Kurus
}

export interface PriceVariant {
  id: string
  title?: string | null
  prices?: PriceRow[] | null
  variant_extension?: { cost?: number | null } | null
}

export interface PriceProduct {
  id: string
  title: string
  /** The product type, whose KDV rate the price carries (adr/0007). */
  type_id?: string | null
  variants?: PriceVariant[] | null
}

export interface PriceLine {
  product_id: string
  product: string
  variant_id: string
  variant: string
  /** Lira, as Medusa keeps it; null when the variant has no base TRY price. */
  before: number | null
  after: number | null
  /** The percent the price moves by, one decimal. */
  change: number | null
  state: "change" | "unchanged" | "skipped"
  /** A server message key when skipped. */
  note: string | null
  below_cost: boolean
}

const lira = (amount: Kurus): number => Number(toMedusaAmount(amount))
const liraOf = (amount: Kurus | null): number | null => (amount === null ? null : lira(amount))

/** A variant's base TRY price in kuruş; null when it has none. */
const baseKurus = (variant: PriceVariant): Kurus | null => {
  const base = baseTryOf(pricesOf(variant.prices))
  return base === undefined ? null : fromMedusaAmount(base.amount, { allowRounding: true })
}

/**
 * Every variant's line under the rule; a product with a price out of
 * range is skipped whole. Prices include KDV (adr/0007) and the unit cost
 * does not: with the product's KDV rate (percent) known, the new price is
 * taken net before it is held against the cost.
 */
export function priceLines(
  product: PriceProduct,
  rule: PriceRule,
  rounding: Rounding,
  vatPercent: number | null = null
): PriceLine[] {
  const lines: PriceLine[] = []
  for (const variant of product.variants ?? []) {
    const base = baseTryOf(pricesOf(variant.prices))
    const before = baseKurus(variant)
    const ruled = nextKurus(base?.amount, { action: "price", ...rule })
    const line = {
      product_id: product.id,
      product: product.title,
      variant_id: variant.id,
      variant: variant.title ?? "",
      before: liraOf(before),
    }
    if (ruled === undefined) {
      lines.push({
        ...line,
        after: null,
        change: null,
        state: "skipped",
        note: "bulk_edit.no_price",
        below_cost: false,
      })
      continue
    }
    const next = rounded(ruled, rounding)
    if (next < 1 || next > MAX_AMOUNT * 100) {
      return (product.variants ?? []).map((each) => ({
        ...line,
        variant_id: each.id,
        variant: each.title ?? "",
        before: liraOf(baseKurus(each)),
        after: null,
        change: null,
        state: "skipped" as const,
        note: "bulk_edit.price_out_of_range",
        below_cost: false,
      }))
    }
    const cost = variant.variant_extension?.cost ?? null
    const net = vatPercent === null ? next : netOfGross(next, vatBps(vatPercent))
    lines.push({
      ...line,
      after: lira(next),
      change:
        before === null || before === 0 ? null : Math.round(((next - before) / before) * 1000) / 10,
      state: before === next ? "unchanged" : "change",
      note: null,
      below_cost: cost !== null && cost > 0 && net < cost,
    })
  }
  return lines
}

/** A product's write under the lines: each changed variant's prices with the new base TRY one. */
export function priceWrite(product: PriceProduct, lines: readonly PriceLine[]) {
  const byId = new Map((product.variants ?? []).map((variant) => [variant.id, variant]))
  return lines.flatMap((line) => {
    const variant = byId.get(line.variant_id)
    if (line.state !== "change" || line.after === null || variant === undefined) {
      return []
    }
    return [{ id: variant.id, prices: nextPrices(pricesOf(variant.prices), line.after) }]
  })
}

/** The lines that put a variant back, for an undo: only where the price is still what was set. */
export function undoPriceWrite(
  product: PriceProduct,
  written: readonly { variant_id: string; before: number | null; after: number | null }[]
) {
  const byId = new Map((product.variants ?? []).map((variant) => [variant.id, variant]))
  const variants: { id: string; prices: ReturnType<typeof nextPrices> }[] = []
  let moved = 0
  for (const each of written) {
    const variant = byId.get(each.variant_id)
    const base = variant === undefined ? undefined : baseTryOf(pricesOf(variant.prices))
    if (
      variant === undefined ||
      base === undefined ||
      each.before === null ||
      each.after === null
    ) {
      moved += 1
      continue
    }
    const now = fromMedusaAmount(base.amount, { allowRounding: true })
    if (now !== fromMedusaAmount(each.after, { allowRounding: true })) {
      moved += 1
      continue
    }
    variants.push({ id: variant.id, prices: nextPrices(pricesOf(variant.prices), each.before) })
  }
  return { variants, moved }
}
