/**
 * Where an insight starts (dashboard "Öne çıkanlar"): every threshold in
 * one place, so a shop's noise is tuned here and nowhere else. Money is
 * lira, rates are ratios (0.2 = 20%), days are Turkish days.
 */

/** The window every change compares: the last 7 days against the 7 before. */
export const WINDOW_DAYS = 7

/** Below this much revenue in the earlier week a change is a small shop's noise. */
export const MIN_WEEK_SALES = 2_000
/** Fewer orders than this in either week and a change says nothing. */
export const MIN_WEEK_ORDERS = 5
/** Revenue moved by at least this much (either way). */
export const SALES_CHANGE = 0.2

/** Order count moved by at least this much, from at least MIN_ORDERS_FOR_COUNT orders. */
export const ORDERS_CHANGE = 0.25
export const MIN_ORDERS_FOR_COUNT = 10

/** Average basket moved by at least this much, both weeks with MIN_ORDERS_FOR_COUNT orders. */
export const BASKET_CHANGE = 0.15

/** A product's sales in the earlier week at least this much before its change counts. */
export const MIN_PRODUCT_SALES = 500
/** A product's sales grew by at least this much. */
export const PRODUCT_SURGE = 0.6
/** A product's sales fell by at least this much. */
export const PRODUCT_DROP = 0.5

/** Days of sales a best seller's stock is read against. */
export const COVER_SALES_DAYS = 14
/** Best sellers looked at for their stock (by units over COVER_SALES_DAYS). */
export const COVER_TOP_VARIANTS = 20
/** Units sold over COVER_SALES_DAYS that make a variant a seller worth watching. */
export const MIN_COVER_UNITS = 5
/** Stock that lasts fewer days than this at the recent pace is running out. */
export const COVER_DAYS = 7

/** Idle stock worth at least this much and at least IDLE_SHARE of the stock's value. */
export const MIN_IDLE_VALUE = 5_000
export const IDLE_SHARE = 0.25

/** Weeks before the last one that make the return rate's own norm. */
export const RETURN_NORM_WEEKS = 4
/** Return requests in the last week before a rise counts. */
export const MIN_WEEK_RETURNS = 3
/** Orders in the norm's weeks before it says anything. */
export const MIN_NORM_ORDERS = 20
/** The week's rate at least this many times the norm, and RETURN_RISE_POINTS above it. */
export const RETURN_RISE = 1.5
export const RETURN_RISE_POINTS = 0.03

/** Searches that found nothing in the week before they are worth a line. */
export const MIN_ZERO_SEARCHES = 5
/** Terms named in the line. */
export const ZERO_TERMS_SHOWN = 3
/** A term is cut to this many characters in the line. */
export const TERM_LENGTH = 40

/** A payment method's or traffic source's share of orders moved by this many points. */
export const SHARE_SHIFT = 0.15
/** Orders in each week before shares are compared. */
export const MIN_SHARE_ORDERS = 20

/** Returning buyers' share moved by this many points, from MIN_BUYERS buyers each week. */
export const RETURNING_SHIFT = 0.15
export const MIN_BUYERS = 15

/** Insights the dashboard shows at most. */
export const MAX_INSIGHTS = 6
