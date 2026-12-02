/**
 * The shops list's views over the live shops (stage one of the control
 * plane's redesign): each a reason to look. What each takes in is
 * `viewSets` (lib/fleet/fleet-facts.ts).
 */
export const SHOP_VIEWS = [
  "unhealthy",
  "off_target",
  "setup_incomplete",
  "overdue",
  "operating",
] as const
export type ShopView = (typeof SHOP_VIEWS)[number]
