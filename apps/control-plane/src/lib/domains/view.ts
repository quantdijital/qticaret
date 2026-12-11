import type { DomainRecord } from "../../modules/tenants/types"
import { omit } from "../omit"
import type { EdgeRecord } from "./cloudflare"
import { edgeState } from "./edge"
import type { EdgeState } from "./edge"
import { routingTarget } from "./target"
import { dnsInstructions, isApex } from "./verification"
import type { DnsInstructions } from "./verification"

/**
 * The domain's custom hostname on Cloudflare for SaaS as staff see it
 * (adr/0061 Ek 2026-12-11): Cloudflare's two statuses, and the TXT
 * records it asks the owner for while it is not ready. A subdomain needs
 * none (its CNAME validates it, Cloudflare answers the certificate's HTTP
 * token itself); an apex gets the hostname's pre-validation TXT too (a
 * flattened CNAME shows Cloudflare no CNAME).
 */
export interface EdgeView {
  status: string | null
  ssl_status: string | null
  state: EdgeState
  records: EdgeRecord[]
}

type ViewSource = Omit<DomainRecord, "tenant_id">

function edgeView(domain: Partial<ViewSource> & Pick<ViewSource, "hostname">): EdgeView | null {
  if (!domain.edge_hostname_id || !domain.edge_status) {
    return null
  }
  const state = edgeState({
    status: domain.edge_status,
    ssl_status: domain.edge_ssl_status ?? null,
  })
  const apex = isApex(domain.hostname)
  const records =
    state === "ready"
      ? []
      : (domain.edge_records?.items ?? []).filter((each) => each.purpose === "certificate" || apex)
  return {
    status: domain.edge_status,
    ssl_status: domain.edge_ssl_status ?? null,
    state,
    records,
  }
}

const EDGE_KEYS = ["edge_hostname_id", "edge_status", "edge_ssl_status", "edge_records"] as const

/**
 * A domain as staff see it (F16.7): its state and, for a custom one, the
 * records its owner publishes (the proof's TXT, where to point) and its
 * Cloudflare for SaaS state. The token travels only inside those records;
 * Cloudflare's ids stay here.
 */
export function domainView<T extends Omit<DomainRecord, "tenant_id">>(
  domain: T,
  target = routingTarget()
): Omit<T, "verification_token" | (typeof EDGE_KEYS)[number]> & {
  dns: DnsInstructions | null
  edge: EdgeView | null
} {
  const token = domain.verification_token
  return {
    ...omit(domain, "verification_token", ...EDGE_KEYS),
    dns: domain.kind === "custom" && token ? dnsInstructions(domain.hostname, token, target) : null,
    edge: domain.kind === "custom" ? edgeView(domain) : null,
  }
}
