/**
 * The shops' own API (adr/0061 §3.2, §3.4, Ek C9): `/tenant-api/*`, a
 * route group apart from the staff's. Every route here is called by a shop
 * backend with a signed request (Ed25519, the shop's `tenant_key`) and by
 * nothing else: no staff session, no cookie, no bearer token is read, and
 * none of it lives under `/admin`, so Medusa's admin authentication never
 * applies and a staff credential opens nothing here. Reachable from the
 * internal network only once deployed (the proxy's rule, F16).
 *
 * Exactly these routes answer; any other `/tenant-api/*` path is a 404
 * before a signature is even read. A unit test holds the table and the
 * route files to each other.
 */

import {
  AI_CREDITS_PATHS,
  AI_CREDIT_ORDER_MAX_BYTES,
  EMAIL_CREDITS_PATHS,
  EMAIL_FORWARDING_MAX_BYTES,
  EMAIL_FORWARDING_PATHS,
  EMAIL_RELAY_MAX_BYTES,
  EMAIL_RELAY_PATHS,
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_DESK_MAX_BYTES,
  SUPPORT_DESK_PATHS,
  MAILBOX_MAX_BYTES,
  MAILBOX_PATHS,
  STAFF_DIRECTORY_MAX_BYTES,
  STAFF_DIRECTORY_PATH,
  USAGE_REPORT_MAX_BYTES,
} from "@qticaret/types/control-plane"
import { AI_GATEWAY_MAX_BODY_BYTES } from "../ai-gateway/limits"

export interface TenantApiRule {
  method: "GET" | "POST" | "PUT"
  /** Lower-cased as Express routes it. */
  path: string
  /** The largest body accepted, in bytes; 0 for none (a GET). */
  maxBodyBytes: number
  /**
   * The body is a provider's, JSON or a form (`POST …/ai/calls`), or a
   * support image's bytes: read as raw bytes before the signature is
   * checked (`api/http/raw-body.ts`), the body parsers off; its signature
   * covers those exact bytes.
   */
  rawBody?: true
}

export const TENANT_API_ROUTES: readonly TenantApiRule[] = [
  // The shop's latest plan document, its pull (the push's fallback)
  { method: "GET", path: "/tenant-api/v1/plan", maxBodyBytes: 0 },
  // Ek C13: the shop's hourly usage report (totals only, the contract's strict schema)
  { method: "POST", path: "/tenant-api/v1/usage", maxBodyBytes: USAGE_REPORT_MAX_BYTES },
  // Ek C20: the shop's own payment history, bound to the request's nonce
  { method: "GET", path: "/tenant-api/v1/billing", maxBodyBytes: 0 },
  // adr/0085 §2: the platform AI credits' status and a top-up request (their own rate profile)
  { method: "GET", path: AI_CREDITS_PATHS.credits, maxBodyBytes: 0 },
  { method: "POST", path: AI_CREDITS_PATHS.orders, maxBodyBytes: AI_CREDIT_ORDER_MAX_BYTES },
  // adr/0085 §2: the gateway's call, a provider's body passed on (6 MB, raw: JSON or a form)
  {
    method: "POST",
    path: AI_CREDITS_PATHS.calls,
    maxBodyBytes: AI_GATEWAY_MAX_BODY_BYTES,
    rawBody: true,
  },
  // adr/0090 §3, docs/27 M1: the e-mail relay (one rendered e-mail, JSON) and the sender's DNS
  { method: "POST", path: EMAIL_RELAY_PATHS.send, maxBodyBytes: EMAIL_RELAY_MAX_BYTES },
  { method: "GET", path: EMAIL_RELAY_PATHS.sender, maxBodyBytes: 0 },
  // docs/27 M2: the marketing e-mail credits and a top-up request (the e-mail rate profile)
  { method: "GET", path: EMAIL_CREDITS_PATHS.credits, maxBodyBytes: 0 },
  { method: "POST", path: EMAIL_CREDITS_PATHS.orders, maxBodyBytes: AI_CREDIT_ORDER_MAX_BYTES },
  // adr/0061 Ek "Destek talepleri": the shop's own support requests (their own rate profile)
  { method: "GET", path: SUPPORT_DESK_PATHS.requests, maxBodyBytes: 0 },
  { method: "POST", path: SUPPORT_DESK_PATHS.requests, maxBodyBytes: SUPPORT_DESK_MAX_BYTES },
  { method: "GET", path: SUPPORT_DESK_PATHS.thread, maxBodyBytes: 0 },
  { method: "POST", path: SUPPORT_DESK_PATHS.messages, maxBodyBytes: SUPPORT_DESK_MAX_BYTES },
  { method: "POST", path: SUPPORT_DESK_PATHS.read, maxBodyBytes: SUPPORT_DESK_MAX_BYTES },
  { method: "POST", path: SUPPORT_DESK_PATHS.status, maxBodyBytes: SUPPORT_DESK_MAX_BYTES },
  // 2026-12-01: an image for the shop's next message, its bytes (raw, 5 MB), and one image's read
  {
    method: "POST",
    path: SUPPORT_DESK_PATHS.attachments,
    maxBodyBytes: SUPPORT_ATTACHMENT_MAX_BYTES,
    rawBody: true,
  },
  { method: "GET", path: SUPPORT_DESK_PATHS.attachment, maxBodyBytes: 0 },
  // docs/27 M7: mailboxes on the shop's domain, the view and one change at a time (the e-mail rate profile)
  { method: "GET", path: MAILBOX_PATHS.mailboxes, maxBodyBytes: 0 },
  { method: "POST", path: MAILBOX_PATHS.mailboxes, maxBodyBytes: MAILBOX_MAX_BYTES },
  // docs/27 M6: free forwarding, its view and one change at a time (the e-mail rate profile)
  { method: "GET", path: EMAIL_FORWARDING_PATHS.forwarding, maxBodyBytes: 0 },
  {
    method: "POST",
    path: EMAIL_FORWARDING_PATHS.forwarding,
    maxBodyBytes: EMAIL_FORWARDING_MAX_BYTES,
  },
  // adr/0094 Ek 2026-12-11 §5: the shop's staff e-mails, the whole set (JSON, its exact bytes signed)
  { method: "PUT", path: STAFF_DIRECTORY_PATH, maxBodyBytes: STAFF_DIRECTORY_MAX_BYTES },
]

/** The table's row for a request (HEAD as GET), or null. */
export function matchTenantApi(method: string, path: string): TenantApiRule | null {
  const verb = method.toUpperCase() === "HEAD" ? "GET" : method.toUpperCase()
  return TENANT_API_ROUTES.find((rule) => rule.method === verb && rule.path === path) ?? null
}
