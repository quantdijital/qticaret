import { z } from "@medusajs/framework/zod"
import { createEdgeClient } from "./cloudflare"
import type { EdgeClient, Fetch } from "./cloudflare"

/**
 * Cloudflare for SaaS's variables (adr/0061 Ek 2026-12-11), part of the
 * control plane's env schema (lib/env.ts). Both set: a proved custom
 * domain becomes a custom hostname of the zone and is `active` only when
 * Cloudflare says so; both unset: the feature is off and F16.7 works as
 * before (development, tests). The token is the zone's "SSL and
 * Certificates: Edit" only; it is never logged.
 */
export const EDGE_ENV = {
  CP_CLOUDFLARE_API_TOKEN: z
    .string()
    .regex(/^[A-Za-z0-9_-]{30,200}$/, "must be a Cloudflare API token")
    .optional(),
  CP_CLOUDFLARE_ZONE_ID: z
    .string()
    .regex(/^[0-9a-f]{32}$/, "must be a Cloudflare zone id (32 hex characters)")
    .optional(),
}

interface EdgeEnv {
  CP_CLOUDFLARE_API_TOKEN?: string | undefined
  CP_CLOUDFLARE_ZONE_ID?: string | undefined
  CP_DOMAIN_CNAME_TARGET?: string | undefined
  CP_DOMAIN_A_TARGETS?: string | undefined
}

/** The cross-variable rules, added to the control plane's schema; messages name variables only. */
export function checkEdgeEnv(env: EdgeEnv, issue: (path: string, message: string) => void) {
  const token = env.CP_CLOUDFLARE_API_TOKEN !== undefined
  const zone = env.CP_CLOUDFLARE_ZONE_ID !== undefined
  if (token !== zone) {
    issue(
      token ? "CP_CLOUDFLARE_ZONE_ID" : "CP_CLOUDFLARE_API_TOKEN",
      "is required with the other Cloudflare variable"
    )
  }
  if (!token || !zone) {
    return
  }
  // Customers point at the fallback origin by CNAME; an address would bypass Cloudflare
  if (env.CP_DOMAIN_CNAME_TARGET === undefined) {
    issue("CP_DOMAIN_CNAME_TARGET", "is required with Cloudflare for SaaS")
  }
  if (env.CP_DOMAIN_A_TARGETS !== undefined) {
    issue("CP_DOMAIN_A_TARGETS", "must be unset with Cloudflare for SaaS")
  }
}

const value = (env: Record<string, string | undefined>, name: string): string | undefined => {
  const raw = env[name]?.trim()
  return raw === undefined || raw === "" ? undefined : raw
}

/** Whether proved domains go to Cloudflare for SaaS here. */
export const edgeEnabled = (env: Record<string, string | undefined> = process.env): boolean =>
  value(env, "CP_CLOUDFLARE_API_TOKEN") !== undefined &&
  value(env, "CP_CLOUDFLARE_ZONE_ID") !== undefined

/** The custom hostname client, or null when the feature is off (both variables are read at startup). */
export function edgeClient(
  env: Record<string, string | undefined> = process.env,
  fetchImpl?: Fetch
): EdgeClient | null {
  const token = value(env, "CP_CLOUDFLARE_API_TOKEN")
  const zoneId = value(env, "CP_CLOUDFLARE_ZONE_ID")
  if (!token || !zoneId) {
    return null
  }
  return createEdgeClient({ token, zoneId, ...(fetchImpl ? { fetch: fetchImpl } : {}) })
}
