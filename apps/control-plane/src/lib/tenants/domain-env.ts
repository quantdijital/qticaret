import { z } from "@medusajs/framework/zod"
import { isLocalEnv } from "@qticaret/server-kit"
import { isUnder, publicDomainProblem } from "./hostname"
import type { ShopDomains } from "./hostname"

const HOST_NAME =
  /^(?=.{1,200}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/

/**
 * The platform's domains (adr/0091, addendum 2026-12-02 §1), part of the
 * control plane's env schema (lib/env.ts). Neither is decided yet; both are
 * settings, never written in code.
 */
export const SHOP_DOMAINS_ENV = {
  // The platform's own domain (adr/0061 §2): a shop's panel is
  // `<slug>.<PLATFORM_DOMAIN>`. `localhost` on this machine
  PLATFORM_DOMAIN: z.string().regex(HOST_NAME, "must be a lower-case host name"),
  // A separate registered domain for the fallback storefronts of shops
  // without their own domain: `<slug>.<STOREFRONT_DOMAIN>`. Unset (until
  // chosen, before the first outside shop): `<slug>-vitrin.<PLATFORM_DOMAIN>`
  STOREFRONT_DOMAIN: z.string().regex(HOST_NAME, "must be a lower-case host name").optional(),
}

interface DomainsEnv {
  NODE_ENV?: string | undefined
  PLATFORM_DOMAIN: string
  STOREFRONT_DOMAIN?: string | undefined
}

// Second-level labels registered under a country code (`com.tr`): the
// registered name is one label longer there. Enough for the names the
// owners may choose; not the Public Suffix List (addendum §4.1 point 3)
const SECOND_LEVELS = new Set(["co", "com", "net", "org", "gen", "web", "biz", "info", "av", "bel"])

/** The registered name a host belongs to (`a.b.example.com.tr` → `example.com.tr`). */
export function registeredDomain(hostname: string): string {
  const labels = hostname.split(".")
  const top = labels[labels.length - 1] ?? ""
  const second = labels[labels.length - 2] ?? ""
  const length = top.length === 2 && SECOND_LEVELS.has(second) ? 3 : 2
  return labels.slice(-length).join(".")
}

/**
 * Once deployed both must be public names; and the storefront domain is
 * a separate registered domain (not the same, not under the other, not a
 * sibling under one registered name): a storefront's scripts must never
 * set cookies the panels receive (§4.1).
 */
export function checkShopDomainsEnv(
  env: DomainsEnv,
  issue: (path: "PLATFORM_DOMAIN" | "STOREFRONT_DOMAIN", message: string) => void
): void {
  const deployed = !isLocalEnv({ NODE_ENV: env.NODE_ENV })
  const platformProblem = deployed ? publicDomainProblem(env.PLATFORM_DOMAIN) : null
  if (platformProblem) {
    issue("PLATFORM_DOMAIN", `${platformProblem} outside development and test`)
  }
  const storefront = env.STOREFRONT_DOMAIN
  if (storefront === undefined) {
    return
  }
  const storefrontProblem = deployed ? publicDomainProblem(storefront) : null
  if (storefrontProblem) {
    issue("STOREFRONT_DOMAIN", `${storefrontProblem} outside development and test`)
  }
  if (isUnder(storefront, env.PLATFORM_DOMAIN) || isUnder(env.PLATFORM_DOMAIN, storefront)) {
    issue(
      "STOREFRONT_DOMAIN",
      "must be apart from PLATFORM_DOMAIN (not the same, neither under the other)"
    )
  } else if (registeredDomain(storefront) === registeredDomain(env.PLATFORM_DOMAIN)) {
    issue(
      "STOREFRONT_DOMAIN",
      "must be a registered domain of its own, apart from PLATFORM_DOMAIN's"
    )
  }
}

/** The two domains as the host name rules take them. */
export const shopDomainsOf = (env: Omit<DomainsEnv, "NODE_ENV">): ShopDomains => ({
  platformDomain: env.PLATFORM_DOMAIN,
  storefrontDomain: env.STOREFRONT_DOMAIN,
})
