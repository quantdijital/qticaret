import { abortableWait as waitAbortably, createChannelLimiter } from "../rate-limit"
import type { RateLimiterOptions as ChannelLimiterOptions } from "../rate-limit"

/**
 * Trendyol's rate limits are per group and per seller, a minute's count that
 * grows with the seller's tier (docs/entegrasyonlar/pazaryeri.md §3, §7):
 * the shared token bucket (`../rate-limit.ts`, in Redis across the server
 * and the worker) per seller and group. The defaults are the lowest tier; a
 * client may raise them for a bigger seller.
 */

export type TrendyolGroup =
  | "product_write"
  | "product_read"
  | "stock_price"
  | "orders"
  | "package_write"
  | "claims_action"
  | "catalog"
  | "account"
  | "qna"
  | "finance"

/** Calls a minute, per seller. */
export const DEFAULT_TRENDYOL_LIMITS: Readonly<Record<TrendyolGroup, number>> = Object.freeze({
  product_write: 200,
  // The listings' reads (filterProducts, batch results): no published group; reconcile's pace
  product_read: 100,
  stock_price: 350,
  orders: 30,
  // Package status, tracking number and label (T-P7a): no published group; the reads' pace (F16)
  package_write: 30,
  claims_action: 5,
  // Category trees, attributes, brands: no published group; kept low, read weekly
  catalog: 30,
  // The health and account reads
  account: 30,
  // Customer questions (read every 15 min, answers by hand) and the settlement statement (daily): no published group (F16)
  qna: 30,
  finance: 30,
})

export type RateLimiterOptions = ChannelLimiterOptions<TrendyolGroup>

/** A timer that an abort clears at once, so a cancelled call does not sit out its wait. */
export const abortableWait = (ms: number, signal?: AbortSignal) =>
  waitAbortably(ms, signal, "trendyol")

export const createRateLimiter = (options: RateLimiterOptions = {}) =>
  createChannelLimiter("trendyol", DEFAULT_TRENDYOL_LIMITS, options)

export type TrendyolRateLimiter = ReturnType<typeof createRateLimiter>
