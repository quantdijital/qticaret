import { STOREFRONT_FALLBACK_SUFFIX } from "@qticaret/types/control-plane"

/**
 * Host names a shop answers on (adr/0061 §2; adr/0091, addendum 2026-12-02
 * §1): its panel at `<slug>.<platform domain>`, its fallback storefront
 * (below) and the shop's own domains. Both domains are settings
 * (`PLATFORM_DOMAIN`, `STOREFRONT_DOMAIN`: not decided yet, local addresses
 * in development); no domain is written in code.
 */

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/

/** The platform's two domains: its own, and the separate one fallback storefronts live under. */
export interface ShopDomains {
  platformDomain: string
  /** Unset until chosen: fallback storefronts then live under the platform's domain. */
  storefrontDomain?: string | undefined
}

/** The shop's panel host, `<slug>.<platform domain>` (addendum §1): its code, never its Mağaza No. */
export const panelHostname = (slug: string, platformDomain: string): string =>
  `${slug}.${platformDomain}`

/**
 * The fallback storefront's host, recorded as the shop's `platform_subdomain`
 * domain: `<slug>.<storefront domain>` once that is set, else
 * `<slug>-vitrin.<platform domain>` (`<slug>.<platform domain>` is the panel's).
 */
export const storefrontHostname = (slug: string, domains: ShopDomains): string =>
  domains.storefrontDomain
    ? `${slug}.${domains.storefrontDomain}`
    : `${slug}${STOREFRONT_FALLBACK_SUFFIX}.${domains.platformDomain}`

/** Whether a host is the domain itself or a name under it. */
export const isUnder = (hostname: string, domain: string): boolean =>
  hostname === domain || hostname.endsWith(`.${domain}`)

/** Lower-cased, the trailing dot of a fully qualified name and surrounding space dropped. */
export const normalizeHostname = (value: string): string =>
  value.trim().toLowerCase().replace(/\.$/, "")

// Names that never reach the public internet (RFC 6761, RFC 6762, ICANN's .internal)
const PRIVATE_SUFFIXES = ["localhost", "local", "test", "internal", "example", "invalid"]

/**
 * Why a domain cannot be the platform's once deployed (C7 review L2), or
 * null: two labels at least, an alphabetic top-level label (so no IP
 * literal), none of the names that never resolve publicly. Development
 * and test keep `localhost`.
 */
export function publicDomainProblem(domain: string): string | null {
  const labels = domain.split(".")
  const top = labels[labels.length - 1] ?? ""
  if (labels.length < 2) {
    return "must have two labels at least"
  }
  if (!/^[a-z]{2,63}$/.test(top)) {
    return "must end in an alphabetic top-level label (no IP address)"
  }
  if (PRIVATE_SUFFIXES.includes(top)) {
    return "must not be a local or reserved name"
  }
  return null
}

export type HostnameProblem = "cp.domain_invalid" | "cp.domain_platform"

/**
 * Why a custom domain cannot be recorded, or null: a public name of two
 * labels at least, letters, digits and hyphens (an internationalised name
 * in its `xn--` form), not an address, not under the platform's domain
 * or the storefront domain (those are the platform's to give).
 */
export function customHostnameProblem(
  hostname: string,
  domains: ShopDomains
): HostnameProblem | null {
  const labels = hostname.split(".")
  const valid =
    hostname.length <= 253 &&
    labels.length >= 2 &&
    labels.every((label) => LABEL.test(label)) &&
    /^[a-z][a-z0-9-]*$/.test(labels[labels.length - 1] ?? "") &&
    !hostname.endsWith(".localhost")
  // Names that never resolve publicly are no shop's address (F16.7 review L8)
  if (!valid || PRIVATE_SUFFIXES.includes(labels[labels.length - 1] ?? "")) {
    return "cp.domain_invalid"
  }
  const { platformDomain, storefrontDomain } = domains
  return isUnder(hostname, platformDomain) ||
    (storefrontDomain !== undefined && isUnder(hostname, storefrontDomain))
    ? "cp.domain_platform"
    : null
}
