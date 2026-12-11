import { isVerifiedDomain } from "../tenants/kinds"
import type { DomainCheckError, DomainVerification } from "../tenants/kinds"
import { EdgeError } from "./cloudflare"
import type { EdgeClient, EdgeHostname, EdgeRecordSet } from "./cloudflare"
import { pendingGap } from "./verification"
import type { CheckOutcome } from "./verification"

/**
 * A proved custom domain on Cloudflare for SaaS (adr/0061 Ek 2026-12-11):
 * after its DNS check, the domain's custom hostname is made (once its TXT
 * proof holds: Cloudflare never hears of a domain the shop has not
 * proved), read, or removed (the domain taken back). The domain is
 * `active` only when Cloudflare has activated the hostname and deployed
 * its certificate, and the domain still points somewhere (Cloudflare's own
 * validation looks for the CNAME; a customer proxying through their own
 * Cloudflare zone shows other addresses, so a "mismatch" does not stop it).
 */

/** What the row keeps of the custom hostname. */
export interface EdgeColumns {
  edge_hostname_id: string | null
  edge_status: string | null
  edge_ssl_status: string | null
  edge_records: EdgeRecordSet | null
}

export interface EdgeRow extends EdgeColumns {
  hostname: string
  verification: DomainVerification
}

export const NO_EDGE: EdgeColumns = {
  edge_hostname_id: null,
  edge_status: null,
  edge_ssl_status: null,
  edge_records: null,
}

const FAILED_STATUS = new Set(["blocked", "moved", "deleted"])
const FAILED_SSL = new Set(["expired", "deleted", "inactive"])

export type EdgeState = "ready" | "pending" | "failed"

/** Cloudflare's two statuses read: ready for traffic, still on its way, or stuck (staff look). */
export function edgeState(hostname: Pick<EdgeHostname, "status" | "ssl_status">): EdgeState {
  if (hostname.status === "active" && hostname.ssl_status === "active") {
    return "ready"
  }
  const ssl = hostname.ssl_status ?? ""
  if (FAILED_STATUS.has(hostname.status) || FAILED_SSL.has(ssl) || ssl.endsWith("_timed_out")) {
    return "failed"
  }
  return "pending"
}

// Reasons the owner acts on first (their DNS), kept over Cloudflare's
const OWNER_FIRST = new Set<DomainCheckError>([
  "txt_lost",
  "dns_unavailable",
  "routing_missing",
  "routing_mismatch",
])
// Warnings an active domain keeps
const ACTIVE_KEEPS = new Set<DomainCheckError>(["txt_lost", "dns_unavailable"])

const EDGE_ERROR: Record<Exclude<EdgeState, "ready"> | "unavailable", DomainCheckError> = {
  pending: "edge_pending",
  failed: "edge_failed",
  unavailable: "edge_unavailable",
}

/**
 * The DNS check's outcome of a proved domain, judged again with
 * Cloudflare's state (pure). `unavailable`: Cloudflare's API did not
 * answer; an active domain stays active (as when DNS does not answer).
 * A domain on its way is checked again on the pending backoff (at most
 * hourly) rather than tomorrow.
 */
export function withEdge(
  outcome: CheckOutcome,
  state: EdgeState | "unavailable",
  was: DomainVerification,
  now: Date
): CheckOutcome {
  if (!isVerifiedDomain(outcome.verification)) {
    return outcome
  }
  const reason = outcome.verification_error
  const ready =
    reason !== "routing_missing" &&
    (state === "ready" || (state === "unavailable" && was === "active"))
  if (ready) {
    return {
      ...outcome,
      verification: "active",
      verification_error: reason && ACTIVE_KEEPS.has(reason) ? reason : null,
    }
  }
  const soon = new Date(now.getTime() + pendingGap(outcome.check_attempts))
  const next =
    outcome.next_check_at && outcome.next_check_at.getTime() > soon.getTime()
      ? soon
      : outcome.next_check_at
  return {
    ...outcome,
    verification: "verified",
    verification_error:
      reason && OWNER_FIRST.has(reason)
        ? reason
        : EDGE_ERROR[state === "ready" ? "pending" : state],
    next_check_at: next,
  }
}

const columnsOf = (hostname: EdgeHostname): EdgeColumns => ({
  edge_hostname_id: hostname.id,
  edge_status: hostname.status,
  edge_ssl_status: hostname.ssl_status,
  edge_records: { items: hostname.records },
})

/** What a removal needs of the domain: its hostname id, else its name if it was proved. */
export type EdgeRemoval = Pick<EdgeRow, "hostname" | "verification" | "edge_hostname_id">

/**
 * A domain's custom hostname removed: by its id, or, for a proved domain
 * with none kept (a creation whose answer was lost), looked up by name so
 * no hostname is left on Cloudflare. A domain never proved never reached
 * Cloudflare: nothing is asked. Throws when Cloudflare does not answer.
 */
export async function removeEdge(client: EdgeClient, row: EdgeRemoval): Promise<void> {
  if (row.edge_hostname_id) {
    await client.remove(row.edge_hostname_id)
  } else if (isVerifiedDomain(row.verification)) {
    await client.removeHostname(row.hostname)
  }
}

export interface EdgeSync {
  outcome: CheckOutcome
  columns: EdgeColumns
  /** A custom hostname this sync made (the workflow's undo removes it). */
  created: string | null
  /** Cloudflare's API failing, for the log (never the token). */
  error: EdgeError | null
}

/**
 * The custom hostname brought in line with the domain's outcome: removed
 * when the domain is no longer proved (Cloudflare would go on proxying a
 * name that changed hands), else made or read; a staff member's check
 * restarts a stalled validation. Removing throws when Cloudflare does not
 * answer: the domain must not drop while its hostname stays.
 */
export async function syncEdge(
  client: EdgeClient,
  row: EdgeRow,
  outcome: CheckOutcome,
  options: { manual?: boolean; now?: Date } = {}
): Promise<EdgeSync> {
  const now = options.now ?? new Date()
  if (!isVerifiedDomain(outcome.verification)) {
    await removeEdge(client, row)
    return { outcome, columns: NO_EDGE, created: null, error: null }
  }
  try {
    let created: string | null = null
    let found: EdgeHostname | null = null
    if (row.edge_hostname_id) {
      const known = row.edge_status
        ? edgeState({ status: row.edge_status, ssl_status: row.edge_ssl_status })
        : "pending"
      found =
        options.manual && known !== "ready"
          ? await client.refresh(row.edge_hostname_id)
          : await client.get(row.edge_hostname_id)
    }
    // None yet, or removed on Cloudflare's side (by hand, or deleted after a week "moved")
    if (!found) {
      const made = await client.ensure(row.hostname)
      found = made.hostname
      created = made.created ? made.hostname.id : null
    }
    return {
      outcome: withEdge(outcome, edgeState(found), row.verification, now),
      columns: columnsOf(found),
      created,
      error: null,
    }
  } catch (error) {
    if (!(error instanceof EdgeError)) {
      throw error
    }
    return {
      outcome: withEdge(outcome, "unavailable", row.verification, now),
      columns: {
        edge_hostname_id: row.edge_hostname_id,
        edge_status: row.edge_status,
        edge_ssl_status: row.edge_ssl_status,
        edge_records: row.edge_records,
      },
      created: null,
      error,
    }
  }
}
