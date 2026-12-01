import type { MarketplaceIssue } from "./issues"
import type { ListingSettings } from "./listing-settings"
import { listPriceOf, referencePrice } from "./price-reference"
import type { PriceHistoryDay } from "./price-reference"
import {
  applyPriceRule,
  channelQuantity,
  listingOverrideOf,
  stockPriceHash,
  termsOf,
} from "./stock-price"
import type { StockPriceValues } from "./stock-price"

/**
 * One listing's line for the channel (T-P4), decided from what the run
 * read: the price through the listing's override or the channel's rule,
 * the struck-through price capped by the channel's ten-day lowest, the
 * stock less the buffer under the marketplace's ceiling. A listing whose
 * product is gone or paused gets 0 at its last price. Pure.
 */

export interface PlanInput {
  listing: {
    status: string
    price_override: unknown
    /** Kuruş. */
    last_sent_price: number | null
  }
  /** Undefined: the variant is gone. */
  variant:
    { tracked: boolean; own: number | null; selling: number | null; sellable: number } | undefined
  settings: ListingSettings
  history: readonly PriceHistoryDay[]
  today: string
  maxStock: number | null
  currency: string
  /** Stock 0 whatever the shelf holds (a paused channel's single zeroing). */
  zero?: boolean
}

export type PlanOutcome =
  | {
      ok: true
      values: StockPriceValues
      hash: string
      /** The discount shown was cut to the ten-day lowest. */
      capped: { desired: number; reference: number | null } | null
      /** The quantity was cut to the marketplace's ceiling. */
      clipped: boolean
    }
  /** `issue` null: nothing to send and nothing wrong (a listing gone before it was ever sent). */
  | { ok: false; issue: MarketplaceIssue | null }

const problem = (code: MarketplaceIssue["code"], field: string): PlanOutcome => ({
  ok: false,
  issue: { code, transient: false, text: "", field, severity: "error" },
})

const done = (
  values: StockPriceValues,
  capped: { desired: number; reference: number | null } | null,
  clipped: boolean
): PlanOutcome => ({ ok: true, values, hash: stockPriceHash(values), capped, clipped })

export function planListing(input: PlanInput): PlanOutcome {
  const { listing, variant, currency } = input
  const gone = variant === undefined || listing.status === "paused"
  if (gone) {
    // Off sale: 0 at the price it last had (a price is part of the call)
    if (listing.last_sent_price === null) {
      return { ok: false, issue: null }
    }
    const price = listing.last_sent_price
    return done({ quantity: 0, salePrice: price, listPrice: price, currency }, null, false)
  }
  if (!variant.tracked) {
    return problem("inventory_untracked", "manage_inventory")
  }
  const terms = termsOf(input.settings, listingOverrideOf(listing.price_override))
  let sale: number | null
  let desiredList: number | null
  if (terms.fixedSale !== null) {
    sale = terms.fixedSale
    desiredList = terms.fixedSale
  } else {
    const current = variant.selling ?? variant.own
    if (current === null) {
      return problem("no_try_price", "prices")
    }
    sale = applyPriceRule(current, terms.rule)
    desiredList = applyPriceRule(variant.own ?? current, terms.rule)
  }
  if (sale === null || desiredList === null) {
    return problem("price_out_of_range", "price_rule")
  }
  const reference = referencePrice(input.history, input.today, listing.last_sent_price)
  const list = listPriceOf({ sale, desiredList, reference, today: input.today })
  const stock = input.zero
    ? { quantity: 0, clipped: false }
    : channelQuantity(variant.sellable, terms.buffer, input.maxStock)
  return done(
    { quantity: stock.quantity, salePrice: sale, listPrice: list.list, currency },
    list.capped ? { desired: Math.max(sale, desiredList), reference } : null,
    stock.clipped
  )
}
