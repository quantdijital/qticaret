import type { MarketplaceIssue } from "./issues"
import { keptListOf } from "./kept-prices"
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
 * product is gone or paused gets 0 at its last price; so does one sent
 * before that a problem now stops (review O2: its old stock must not stay
 * on sale). Pure.
 */

export interface PlanInput {
  listing: {
    status: string
    price_override: unknown
    /** The import's kept marketplace prices (`kept-prices.ts`); absent or null: none. */
    marketplace_prices?: unknown
    /** Kuruş. */
    last_sent_price: number | null
    /** Units; null before a stock went (or after the marketplace refused the first). */
    last_sent_stock?: number | null
    /** Adopted by the product import: no 0 before a stock went once or the shop chose. */
    zero_guard?: boolean | null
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
      /** A problem stops the listing: the line is its 0 at the last price, the issue is told. */
      issue?: MarketplaceIssue
    }
  /** `issue` null: nothing to send and nothing wrong (a listing gone before it was ever sent). */
  | { ok: false; issue: MarketplaceIssue | null }

const issueOf = (code: MarketplaceIssue["code"], field: string): MarketplaceIssue => ({
  code,
  transient: false,
  text: "",
  field,
  severity: "error",
})

const done = (
  values: StockPriceValues,
  capped: { desired: number; reference: number | null } | null,
  clipped: boolean
): PlanOutcome => ({ ok: true, values, hash: stockPriceHash(values), capped, clipped })

/**
 * A listing the product import adopted, live on the marketplace with the
 * seller's stock, that no stock of ours reached yet and the shop did not
 * release: a 0 would take it off sale unasked (PR #683 review C2). The
 * shop's own channel pause (`zero`) is its choice and goes.
 */
export const awaitsFirstStock = (input: Pick<PlanInput, "listing" | "zero">): boolean =>
  input.zero !== true &&
  input.listing.zero_guard === true &&
  (input.listing.last_sent_stock ?? null) === null

/** 0 at the price it last had (a price is part of the call); nothing if never sent. */
function offSale(input: PlanInput, issue: MarketplaceIssue | null): PlanOutcome {
  const price = input.listing.last_sent_price
  if (price === null || awaitsFirstStock(input)) {
    return { ok: false, issue }
  }
  const line = done(
    { quantity: 0, salePrice: price, listPrice: price, currency: input.currency },
    null,
    false
  )
  return issue && line.ok ? { ...line, issue } : line
}

export function planListing(input: PlanInput): PlanOutcome {
  const { listing, variant, currency } = input
  if (variant === undefined || listing.status === "paused") {
    return offSale(input, null)
  }
  if (!variant.tracked) {
    return offSale(input, issueOf("inventory_untracked", "manage_inventory"))
  }
  const terms = termsOf(input.settings, listingOverrideOf(listing.price_override))
  const keptList = keptListOf(listing.marketplace_prices, terms.fixedSale, input.today)
  let sale: number | null
  let desiredList: number | null
  if (terms.fixedSale !== null) {
    sale = terms.fixedSale
    desiredList = keptList ?? terms.fixedSale
  } else {
    const current = variant.selling ?? variant.own
    if (current === null) {
      return offSale(input, issueOf("no_try_price", "prices"))
    }
    sale = applyPriceRule(current, terms.rule)
    desiredList = applyPriceRule(variant.own ?? current, terms.rule)
  }
  if (sale === null || desiredList === null) {
    return offSale(input, issueOf("price_out_of_range", "price_rule"))
  }
  const reference = referencePrice(input.history, input.today, listing.last_sent_price, sale)
  // The seller's own display on the marketplace, unchanged for REFERENCE_DAYS from the adoption
  // while its sale price stands (walk defect 2, review C1): we hold no history from before it
  const list =
    keptList !== null
      ? { list: keptList, capped: false }
      : listPriceOf({ sale, desiredList, reference, today: input.today })
  const stock = input.zero
    ? { quantity: 0, clipped: false }
    : channelQuantity(variant.sellable, terms.buffer, input.maxStock)
  if (stock.quantity === 0 && awaitsFirstStock(input)) {
    return { ok: false, issue: null }
  }
  return done(
    { quantity: stock.quantity, salePrice: sale, listPrice: list.list, currency },
    list.capped ? { desired: Math.max(sale, desiredList), reference } : null,
    stock.clipped
  )
}
