import { customHostnameProblem, normalizeHostname, storefrontHostname } from "./hostname"
import type { HostnameProblem, ShopDomains } from "./hostname"
import { slugProblem } from "./slug"
import type { SlugProblem } from "./slug"

/**
 * Whether a new shop's address can be had (C11's wizard, before the record
 * is made): the slug by its rules and whether a shop has it or ever had
 * it, the fallback storefront host it records, a code it may be mistaken
 * for (a warning, never a refusal), and an own domain by its rules and
 * whether any shop answers on it. The create route checks all of it again; this only saves a person
 * from finding out at the last step.
 */

export interface AvailabilityLookups {
  /** Whether any shop has or had it, a deleted one too: a code is never handed on. */
  slugTaken: (slug: string) => Promise<boolean>
  /** Another code, a deleted shop's too, that reads the same (`shopCodeLookalikeKey`), or null. */
  slugLookalike: (slug: string) => Promise<string | null>
  hostTaken: (hostname: string) => Promise<boolean>
}

export interface SlugAvailability {
  value: string
  /** The fallback storefront's host the record keeps (lib/tenants/hostname.ts). */
  hostname: string
  problem: SlugProblem | "cp.slug_taken" | "cp.domain_taken" | null
  /** A free code that may be mistaken for this existing one: the operator is warned. */
  lookalike: string | null
}

export interface HostnameAvailability {
  value: string
  problem: HostnameProblem | "cp.domain_taken" | null
}

export async function slugAvailability(
  slug: string,
  domains: ShopDomains,
  lookups: AvailabilityLookups
): Promise<SlugAvailability> {
  const value = slug.trim().toLowerCase()
  const hostname = storefrontHostname(value, domains)
  const refused = (problem: SlugAvailability["problem"]): SlugAvailability => ({
    value,
    hostname,
    problem,
    lookalike: null,
  })
  const rule = slugProblem(value)
  if (rule) {
    return refused(rule)
  }
  if (await lookups.slugTaken(value)) {
    return refused("cp.slug_taken")
  }
  // The record checks its host apart from its slug: both must be free
  if (await lookups.hostTaken(hostname)) {
    return refused("cp.domain_taken")
  }
  return { value, hostname, problem: null, lookalike: await lookups.slugLookalike(value) }
}

export async function hostnameAvailability(
  hostname: string,
  domains: ShopDomains,
  lookups: AvailabilityLookups
): Promise<HostnameAvailability> {
  const value = normalizeHostname(hostname)
  const rule = customHostnameProblem(value, domains)
  if (rule) {
    return { value, problem: rule }
  }
  return { value, problem: (await lookups.hostTaken(value)) ? "cp.domain_taken" : null }
}
