import { randomBytes } from "node:crypto"
import { isIP } from "node:net"
import type { DomainCheckError, DomainVerification } from "../tenants/kinds"

/**
 * A custom domain's proof (F16.7, adr/0061 §2): the shop publishes a TXT
 * record `_qticaret-verify.<host>` holding `qticaret-verify=<token>`; the
 * control plane only asks DNS for it (no connection to the host itself).
 * Once proved the domain is `verified`; once it also points at the
 * platform's edge (`CP_DOMAIN_CNAME_TARGET`, `CP_DOMAIN_A_TARGETS`) it is
 * `active`. TLS for it is the server's (F16), not decided here.
 */

export const TXT_PREFIX = "_qticaret-verify"
export const TXT_VALUE_PREFIX = "qticaret-verify="

/** 32 hex characters: unguessable, so no one else's record can prove it. */
export const newVerificationToken = (): string => randomBytes(16).toString("hex")

export const txtNameOf = (hostname: string): string => `${TXT_PREFIX}.${hostname}`
export const txtValueOf = (token: string): string => `${TXT_VALUE_PREFIX}${token}`

/** Where a domain is to point: a host for a CNAME, addresses for an apex's A/AAAA. */
export interface RoutingTarget {
  cname: string | null
  addresses: string[]
}

const HOST = /^(?=.{1,253}$)(?:(?!-)[a-z0-9-]{1,63}(?<!-)\.)+[a-z][a-z0-9-]*$/

/** `CP_DOMAIN_CNAME_TARGET` and `CP_DOMAIN_A_TARGETS` read; throws on a malformed value. */
export function parseRoutingTarget(cname?: string, addresses?: string): RoutingTarget {
  const trimmed = cname?.trim().toLowerCase().replace(/\.$/, "") ?? ""
  const host = trimmed === "" ? null : trimmed
  if (host !== null && !HOST.test(host)) {
    throw new Error("must be a host name")
  }
  const list = (addresses ?? "")
    .split(",")
    .map((each) => each.trim().toLowerCase())
    .filter(Boolean)
  if (list.some((each) => isIP(each) === 0) || list.length > 16) {
    throw new Error("must list IP addresses")
  }
  return { cname: host, addresses: list }
}

/**
 * Second-level suffixes under which names are registered (review L7): the
 * Turkish ones (`com.tr`, nic.tr's list) and a few common elsewhere. Not a
 * full public suffix list: a miss only shows a CNAME where an A record was
 * needed, and the owner's DNS host says so.
 */
const SECOND_LEVEL = new Set([
  ...[
    "com",
    "net",
    "org",
    "gen",
    "web",
    "biz",
    "info",
    "av",
    "bel",
    "dr",
    "edu",
    "gov",
    "k12",
    "name",
    "pol",
    "tel",
    "tsk",
    "tv",
    "bbs",
  ].map((label) => `${label}.tr`),
  "co.uk",
  "org.uk",
  "com.au",
  "com.cy",
  "co.at",
  "com.de",
])

/** Whether a host is a zone's apex (a CNAME is not allowed there): `x.com`, `x.com.tr`. */
export function isApex(hostname: string): boolean {
  const labels = hostname.split(".")
  const suffix = labels.slice(-2).join(".")
  return labels.length === (SECOND_LEVEL.has(suffix) ? 3 : 2)
}

/** The records the panel shows the shop's owner: the proof, then where to point. */
export interface DnsInstructions {
  txt: { name: string; value: string }
  /**
   * `apex`: a CNAME asked for at a zone's apex (Cloudflare for SaaS: no
   * A records to give). Most DNS hosts refuse one there; the panel says to
   * use `www`, or the host's CNAME flattening (ALIAS/ANAME) if it has one.
   */
  routing: { type: "CNAME" | "A"; name: string; values: string[]; apex?: true } | null
}

export function dnsInstructions(
  hostname: string,
  token: string,
  target: RoutingTarget
): DnsInstructions {
  const txt = { name: txtNameOf(hostname), value: txtValueOf(token) }
  // A subdomain points by CNAME; an apex by A records (or its DNS host's CNAME flattening)
  const apex = isApex(hostname)
  if (target.cname && !(apex && target.addresses.length > 0)) {
    return {
      txt,
      routing: {
        type: "CNAME",
        name: hostname,
        values: [target.cname],
        ...(apex ? { apex: true as const } : {}),
      },
    }
  }
  if (target.addresses.length > 0) {
    return { txt, routing: { type: "A", name: hostname, values: target.addresses } }
  }
  return { txt, routing: null }
}

/** What DNS said: the proof, and where the host points. */
export type TxtFinding = "match" | "mismatch" | "missing" | "unavailable"
export type RoutingFinding = "match" | "mismatch" | "missing" | "unknown" | "unavailable"

export interface DnsFinding {
  txt: TxtFinding
  routing: RoutingFinding
}

/** A domain's check state as the row holds it. */
export interface CheckState {
  verification: DomainVerification
  verification_error: DomainCheckError | null
  verified_at: Date | null
  /** Since when a proved domain's TXT proof has been gone (null: it is there). */
  txt_lost_since: Date | null
  check_attempts: number
  created_at: Date
}

export interface CheckOutcome {
  verification: DomainVerification
  verification_error: DomainCheckError | null
  verified_at: Date | null
  txt_lost_since: Date | null
  last_checked_at: Date
  next_check_at: Date | null
  check_attempts: number
}

const MINUTE = 60_000
/** A pending domain is proved within a week or given up (a manual check can still prove it). */
export const PENDING_MAX_AGE_MS = 7 * 24 * 60 * MINUTE
/** A pending domain's checks: 1, 2, 4… minutes apart, at most an hour. */
export const PENDING_MAX_GAP_MS = 60 * MINUTE
/** A proved domain is checked again once a day: its routing, and that the proof is still there. */
export const PROVED_GAP_MS = 24 * 60 * MINUTE
/**
 * A proved domain whose proof has been gone this long while it does not
 * point at the platform is taken back (F16.7 review M1): the domain has
 * most likely changed hands, and the shop's links must not lead there.
 */
export const LOST_GRACE_MS = 14 * 24 * 60 * MINUTE

export function pendingGap(attempts: number): number {
  return Math.min(2 ** Math.min(Math.max(attempts - 1, 0), 16) * MINUTE, PENDING_MAX_GAP_MS)
}

const txtError: Record<Exclude<TxtFinding, "match">, DomainCheckError> = {
  missing: "txt_missing",
  mismatch: "txt_mismatch",
  unavailable: "dns_unavailable",
}

function routingError(routing: RoutingFinding): DomainCheckError | null {
  if (routing === "missing") {
    return "routing_missing"
  }
  return routing === "mismatch" ? "routing_mismatch" : null
}

/**
 * The domain's next state after a check (pure; the rules F16.7 sets):
 * - the proof found: `active` when it points at the platform, else `verified`
 *   (with why it is not active, when the target is known);
 * - a proved domain whose proof is gone stays proved, warned (`txt_lost`);
 *   only after `LOST_GRACE_MS` without the proof and without pointing at
 *   the platform is it `failed` (`txt_lost`): a domain that changed hands
 *   must not stay the shop's address (the caller drops it as primary);
 * - DNS not answering changes no state, only the reason;
 * - a pending domain unproved past its week is `failed` (`expired`); the
 *   job stops, a manual check (`manual`) may still prove it.
 */
export function nextCheckState(
  state: CheckState,
  finding: DnsFinding,
  now: Date,
  options: { manual?: boolean } = {}
): CheckOutcome {
  const attempts = state.check_attempts + 1
  const base = { last_checked_at: now, check_attempts: attempts }
  const proved = state.verification === "verified" || state.verification === "active"
  if (finding.txt === "match") {
    // DNS not answering for the routing keeps what was known
    const routing =
      finding.routing === "unavailable"
        ? state.verification === "active"
          ? "match"
          : "unknown"
        : finding.routing
    return {
      ...base,
      verification: routing === "match" ? "active" : "verified",
      verification_error: routingError(routing),
      verified_at: state.verified_at ?? now,
      txt_lost_since: null,
      next_check_at: new Date(now.getTime() + PROVED_GAP_MS),
    }
  }
  if (proved) {
    if (finding.txt === "unavailable") {
      return {
        ...base,
        verification: state.verification,
        verification_error: "dns_unavailable",
        verified_at: state.verified_at,
        txt_lost_since: state.txt_lost_since,
        next_check_at: new Date(now.getTime() + PROVED_GAP_MS),
      }
    }
    const since = state.txt_lost_since ?? now
    const gone =
      finding.routing !== "match" &&
      finding.routing !== "unavailable" &&
      now.getTime() - new Date(since).getTime() >= LOST_GRACE_MS
    return {
      ...base,
      verification: gone ? "failed" : state.verification,
      verification_error: "txt_lost",
      verified_at: gone ? null : state.verified_at,
      txt_lost_since: since,
      next_check_at: gone ? null : new Date(now.getTime() + PROVED_GAP_MS),
    }
  }
  const error = txtError[finding.txt]
  const expired = now.getTime() - new Date(state.created_at).getTime() >= PENDING_MAX_AGE_MS
  if (state.verification === "failed" || (expired && !options.manual)) {
    return {
      ...base,
      verification: "failed",
      verification_error: state.verification === "failed" ? error : "expired",
      verified_at: null,
      txt_lost_since: null,
      next_check_at: null,
    }
  }
  return {
    ...base,
    verification: "pending",
    verification_error: error,
    verified_at: null,
    txt_lost_since: null,
    next_check_at: new Date(now.getTime() + pendingGap(attempts)),
  }
}
