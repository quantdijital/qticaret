/**
 * Mağaza No (owner decision 2026-11-29): the short number a shop's owner
 * types at the platform's panel entry to reach the shop's own panel. The
 * control plane issues it once, at the shop's creation: random (never in
 * creation order), six digits and seven once six run low, no leading zero,
 * unique and never changed or reused. It is not a secret: it only names
 * which panel's sign-in page opens; the e-mail and password are checked by
 * the shop's own backend.
 */
export const SHOP_NO_PATTERN = /^[1-9][0-9]{5,6}$/

export const isShopNo = (value: unknown): value is string =>
  typeof value === "string" && SHOP_NO_PATTERN.test(value)
