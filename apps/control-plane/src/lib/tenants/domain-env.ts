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

/**
 * Once deployed both must be public names; and the storefront domain is
 * apart from the platform's (neither the same nor one under the other):
 * a storefront's scripts must never be the panels' siblings (§4.1).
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
  }
}

/** The two domains as the host name rules take them. */
export const shopDomainsOf = (env: Omit<DomainsEnv, "NODE_ENV">): ShopDomains => ({
  platformDomain: env.PLATFORM_DOMAIN,
  storefrontDomain: env.STOREFRONT_DOMAIN,
})
