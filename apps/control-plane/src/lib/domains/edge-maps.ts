import type { TenantStatus } from "@qticaret/types/control-plane"
import { isVerifiedDomain } from "../tenants/kinds"
import type { DomainKind, DomainVerification } from "../tenants/kinds"
import { isApex } from "./verification"

/**
 * The platform nginx's own-domain maps (infra/nginx README "Özel alan
 * adı"), made from the control plane's records instead of by hand:
 *
 * - `domains.map`: host → Mağaza No. A verified own domain (TXT proved,
 *   `verified` or `active`), and, for a verified apex, its `www.` twin when
 *   no shop has proved that name itself. Only apex → www: the apex's proof
 *   covers its zone, a `www.` name's proof says nothing of the apex
 *   (security review 2026-12-12).
 * - `redirects.map`: such a twin → the shop's primary own domain (or the
 *   domain it pairs with when the primary is the platform subdomain): one
 *   address per page (docs/13), the owner adds no second record.
 * - `primary.map`: shop code → its primary own domain (its fallback
 *   storefront name answers 301 there, its panel may frame it).
 *
 * The files are nginx configuration: every value is checked against the
 * README's patterns and a row that fails is left out (and reported), never
 * written. A closed shop has no storefront left: none of its rows.
 */

export interface EdgeDomainRow {
  hostname: string
  kind: DomainKind
  verification: DomainVerification
  is_primary: boolean
  shop_no: string
  code: string
  status: TenantStatus
}

export interface EdgeMaps {
  domains: string
  redirects: string
  primary: string
}

export interface EdgeMapsResult {
  maps: EdgeMaps
  /** Rows left out because a value is not what the files may carry (logged, never written). */
  skipped: string[]
}

export const EDGE_MAP_FILES = {
  domains: "domains.map",
  redirects: "redirects.map",
  primary: "primary.map",
} as const

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/
const SHOP_NO = /^[1-9][0-9]{5,6}$/
const CODE = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,29}$/
const MAX_HOST = 253

const HEADER = "# Written by the control plane (lib/domains/edge-maps.ts); edits here are lost.\n"

const hostValid = (host: string) => host.length <= MAX_HOST && HOST.test(host)

/** `www.<apex>` for an apex; null for any other name (a `www.` name's proof is not the apex's). */
export function twinOf(hostname: string): string | null {
  return isApex(hostname) ? `www.${hostname}` : null
}

const lines = (entries: Map<string, string>) =>
  HEADER +
  [...entries]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key} ${value};\n`)
    .join("")

/**
 * The three maps from every custom domain row (any state) and the names
 * the platform keeps for itself (its domain and the storefront domain, and
 * everything under them): a twin is never one of those, nor a name some
 * shop has proved. A pending or failed row does not hold a twin back (one
 * shop recording another's `www.` name would block it; review 2026-12-12):
 * once that row is proved, the twin gives way.
 */
export function renderEdgeMaps(
  rows: readonly EdgeDomainRow[],
  platformDomains: readonly string[]
): EdgeMapsResult {
  const skipped: string[] = []
  const recorded = new Set(
    rows.filter((row) => isVerifiedDomain(row.verification)).map((row) => row.hostname)
  )
  const platform = (host: string) =>
    platformDomains.some((domain) => host === domain || host.endsWith(`.${domain}`))

  const live = rows.filter(
    (row) => row.kind === "custom" && isVerifiedDomain(row.verification) && row.status !== "closed"
  )
  const usable = live.filter((row) => {
    const ok =
      hostValid(row.hostname) &&
      !platform(row.hostname) &&
      SHOP_NO.test(row.shop_no) &&
      CODE.test(row.code)
    if (!ok) {
      skipped.push(row.hostname)
    }
    return ok
  })

  const primaryOf = new Map<string, string>()
  for (const row of usable) {
    if (row.is_primary) {
      primaryOf.set(row.shop_no, row.hostname)
    }
  }

  const domains = new Map<string, string>()
  const redirects = new Map<string, string>()
  const primary = new Map<string, string>()
  for (const row of usable) {
    domains.set(row.hostname, row.shop_no)
    if (row.is_primary) {
      primary.set(row.code, row.hostname)
    }
  }
  for (const row of usable) {
    const twin = twinOf(row.hostname)
    if (!twin || recorded.has(twin) || domains.has(twin) || platform(twin) || !hostValid(twin)) {
      continue
    }
    domains.set(twin, row.shop_no)
    redirects.set(twin, primaryOf.get(row.shop_no) ?? row.hostname)
  }
  return {
    maps: { domains: lines(domains), redirects: lines(redirects), primary: lines(primary) },
    skipped,
  }
}
