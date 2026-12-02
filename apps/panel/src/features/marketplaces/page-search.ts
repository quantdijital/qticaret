/**
 * A channel page's address: its open tab (`?part=`, PageTabs) and the
 * Issues tab's kind filter (`?trigger=listing_rejected`), so a bell alert
 * opens the issues it is about. Anything not text is left out.
 */
export interface MarketplaceSearch {
  part?: string
  trigger?: string
}

const TRIGGER = /^[a-z_]{1,40}$/

export function marketplaceSearch(search: Record<string, unknown>): MarketplaceSearch {
  const part = search["part"]
  const trigger = search["trigger"]
  return {
    ...(typeof part === "string" ? { part } : {}),
    ...(typeof trigger === "string" && TRIGGER.test(trigger) ? { trigger } : {}),
  }
}

export const MARKETPLACE_TABS = ["general", "products", "issues", "claims", "mapping"] as const
export type MarketplaceTab = (typeof MARKETPLACE_TABS)[number]
