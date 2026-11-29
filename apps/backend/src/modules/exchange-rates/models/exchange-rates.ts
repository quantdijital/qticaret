import { model } from "@medusajs/framework/utils"

/**
 * A day's published rates for one currency (docs/24 §3 D1-2): lira per
 * one unit, as the publisher wrote them (decimal strings, never floats).
 * One row per source, currency and day; a second fetch of the day leaves
 * it as it is.
 */
export const ExchangeRate = model
  .define("exchange_rate", {
    id: model.id({ prefix: "exr" }).primaryKey(),
    source: model.text(),
    currency_code: model.text(),
    /** The bulletin's day, YYYY-MM-DD. */
    rate_date: model.text(),
    forex_buying: model.text(),
    forex_selling: model.text(),
    fetched_at: model.dateTime(),
    /**
     * Set when the day's rate moved past the daily guard and was not used
     * (security review M2): the bulletin is kept for the platform admin to
     * see and accept (`exchange_rates.accept_rate_jump`); a rejected row is
     * never the last rate a new one is compared with.
     */
    rejected_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["source", "currency_code", "rate_date"], unique: true }])

/**
 * One writing of the international currency's prices from a rate: which
 * rate, which of its kinds, the margin and rounding as the settings said.
 * Its id keys the prices kept for carts locked to it (`exchange_run_id`
 * price rule), and an order says which one priced it.
 */
export const ExchangePriceRun = model
  .define("exchange_price_run", {
    id: model.id({ prefix: "exrun" }).primaryKey(),
    currency_code: model.text(),
    source: model.text(),
    rate_date: model.text(),
    rate_type: model.text(),
    /** The rate the prices were divided by, lira per unit. */
    rate: model.text(),
    /** Percent, as a decimal string ("2.5"). */
    margin_percent: model.text(),
    rounding: model.text(),
    variant_count: model.number().default(0),
    applied_at: model.dateTime(),
  })
  .indexes([{ on: ["currency_code", "applied_at"] }])

/**
 * A cart's price run, fixed when the cart first takes the international
 * currency (docs/24 §3 D1-2): its lines are priced at that run's prices
 * through checkout, and the order records it. Server-side only: a cart's
 * metadata is the shopper's to write, this is not.
 */
export const CartRateLock = model.define("cart_rate_lock", {
  id: model.id({ prefix: "exlock" }).primaryKey(),
  cart_id: model.text().unique(),
  run_id: model.text(),
  currency_code: model.text(),
  locked_at: model.dateTime(),
})

/**
 * A variant's price in the international currency set by hand (docs/24
 * §3 D2-1): it overrides the rate's price, as Shopify's fixed price
 * overrides its percentage. The price run writes this amount instead of
 * the conversion, as the base price and as its kept price, so a locked
 * cart sees it too. Removed, the variant goes back to the rate's price.
 */
export const VariantManualPrice = model
  .define("variant_manual_price", {
    id: model.id({ prefix: "vmprice" }).primaryKey(),
    variant_id: model.text(),
    currency_code: model.text(),
    /** Whole minor units (cents): 2999 is 29.99. */
    amount: model.number(),
    /** The staff user who set it last. */
    updated_by: model.text().nullable(),
  })
  .indexes([{ on: ["variant_id", "currency_code"], unique: true }])
