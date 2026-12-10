import { FEATURE_FLAG_KEY } from "./registry"

/**
 * The feature flags the plan document carries (adr/0012, adr/0061 Ek C9):
 * the shop's `owner: platform` flags (the platform's word) and `owner:
 * package` ones, whose value here is the grant; a granted package feature
 * the shop then turns on or off itself (adr/0085 Ek 2026-12-06). The shop's registry
 * (`apps/backend` platform-settings `features.ts`) is the one that applies
 * them; a backend unit test holds this list and that registry to the same
 * keys and defaults, so the control plane can never offer a flag the shop
 * does not know, nor miss one it does. A new flag is added to both in one
 * change.
 */
export interface PlatformFlagDefinition {
  key: string
  /** What the shop uses without a document, and what a package without a value gets. */
  default: boolean
  /** Like the shop's test flags: present under NODE_ENV=test only. */
  testOnly?: true
}

export const PLATFORM_FLAGS: readonly PlatformFlagDefinition[] = Object.freeze([
  // Product videos (adr/0069 §12), the first business flag: on unless a package turns it off.
  // Added to the shops first, then offered by the control plane (docs/08 "Ekleme")
  { key: "catalog.product_videos", default: true },
  // AI with the shop's own service key (adr/0071 §6): a privilege the platform grants a
  // shop (adr/0085 Ek 2026-12-03), off unless a package or the shop's exception turns it on
  { key: "ai.own_keys", default: false },
  // AI paid with the platform's credits (adr/0085): the default way since 2026-12-03 (Ek),
  // on unless a package turns it off
  { key: "ai.platform_credits", default: true },
  // Selling abroad in a foreign currency (docs/24 D1): the platform says the legal
  // preconditions are met (English contracts E1, lawyer and accountant answers); off until then
  { key: "sales.international_ready", default: false },
  // A daily exchange rate rejected for moving more than 20% accepted by the platform
  // admin (docs/24 D1-2, security review M2); turned off again once the rate is in
  { key: "exchange_rates.accept_rate_jump", default: false },
  // Selling on Trendyol (adr/0092 §7): the Büyüme package's; off until a package turns it on
  { key: "marketplaces.trendyol", default: false },
  // Selling on n11 (adr/0092): sold per shop like Trendyol; off until a package turns it on
  { key: "marketplaces.n11", default: false }, // gitleaks:allow (a flag name)
  // The shop's test-only platform flag (`test.platform_sample`): the path proven end to end
  { key: "test.platform_sample", default: true, testOnly: true },
])

/** The platform flags in force under `nodeEnv` (the shop's `featureRegistry` rule). */
export function platformFlags(nodeEnv: string | undefined): readonly PlatformFlagDefinition[] {
  return PLATFORM_FLAGS.filter((flag) => flag.testOnly !== true || nodeEnv === "test")
}

/** Whether `key` is a platform flag under `nodeEnv`. */
export function isPlatformFlag(key: string, nodeEnv: string | undefined): boolean {
  return FEATURE_FLAG_KEY.test(key) && platformFlags(nodeEnv).some((flag) => flag.key === key)
}
