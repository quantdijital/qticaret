import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { codeSummary } from "@qticaret/server-kit"
import { APP_ENTRY_PATHS, parseStaffAppOrigins } from "@qticaret/types/control-plane"
import { entryCodeStore } from "../../lib/app-entry/code-store"
import type { EntryDeps } from "../../lib/app-entry/codes"
import { auditKeyOf, directoryEmailHash, entryCodeHash } from "../../lib/app-entry/email-hash"
import { appReviewOf, reviewCodeHashFor } from "../../lib/app-entry/review"
import { entryShopsOf } from "../../lib/app-entry/shops"
import { parseEnv } from "../../lib/env"
import { APP_ENTRY_PATH } from "../../lib/route-allowlist"
import { appEntryCodeEmail } from "../../lib/mail/app-entry-code"
import { emailTransport } from "../../lib/mail/transport"
import { CP_RATE_LIMIT_PROFILES } from "../../lib/rate-limit-profiles"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import type CpAuditModuleService from "../../modules/cp-audit/service"
import { keyed } from "./caller"
import { rateLimit } from "./rate-limit"
import { loggerOf, rejectRequest } from "./request"

/**
 * The staff app's entry gate (adr/0094 Ek 2026-12-11 §5): two public
 * routes under `/public/app-entry`, before anyone has signed in anywhere.
 * Off (404) while `STAFF_APP_ORIGINS` is unset. Their CORS answers the
 * app's own origins only and never carries credentials (no cookie is read
 * here); a browser request from any other origin is refused. A request
 * with no Origin (the app's native HTTP) passes, counted like any other.
 */

/** The app's origins this control plane answers; null: the gate is off. */
export function staffAppOrigins(): readonly string[] | null {
  const value = parseEnv().STAFF_APP_ORIGINS
  return value === undefined ? null : parseStaffAppOrigins(value)
}

const PREFLIGHT_MAX_AGE_S = 600

/**
 * The gate's switch and its CORS, before the rate limits: off answers 404
 * as an unknown path would; a preflight from the app answers 204 here; any
 * other origin is refused 403 (no CORS header is ever given to it).
 */
export function appEntryGate(
  origins: () => readonly string[] | null = staffAppOrigins
): (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => void {
  return (req, res, next) => {
    const allowed = origins()
    if (allowed === null) {
      rejectRequest(
        req,
        res,
        404,
        { type: "not_found", message: "errors.not_found" },
        "app_entry_off"
      )
      return
    }
    const origin = req.headers.origin
    if (origin !== undefined) {
      // The header carries the configured entry, never the request's own value
      const listed = allowed.find((entry) => entry === origin)
      if (listed === undefined) {
        rejectRequest(
          req,
          res,
          403,
          { type: "not_allowed", message: "errors.cors_rejected" },
          "app_entry_origin"
        )
        return
      }
      res.setHeader("Access-Control-Allow-Origin", listed)
      res.setHeader("Vary", "Origin")
    }
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "POST")
      res.setHeader("Access-Control-Allow-Headers", "content-type")
      res.setHeader("Access-Control-Max-Age", String(PREFLIGHT_MAX_AGE_S))
      res.status(204).end()
      return
    }
    next()
  }
}

/** The e-mail a gate request names (the per-address limit's identity); none when absent. */
export function appEntryEmailOf(req: MedusaRequest): string | undefined {
  const value = (req.body as Record<string, unknown> | undefined)?.["email"]
  return typeof value === "string" && value.length <= 254 ? value : undefined
}

/**
 * The gate's middlewares, in order: the switch and CORS, then the limits
 * (adr/0094 Ek §5): a code asked for, per address (20 an hour) and per
 * e-mail from every address (3 an hour, 10 a day; anyone may spend a
 * stranger's, which only delays their code); a code tried, per address (30
 * in 15 minutes) and per e-mail from every address (10 an hour, 30 a day;
 * PR #736 review D2: a new code's five tries start afresh). These limits
 * are the guessing bound: a store that fails outright refuses (503), never
 * lets a try through uncounted (PR #746 review).
 */
const perEmail = { identity: appEntryEmailOf, failClosed: true }

export const APP_ENTRY_ROUTE_MIDDLEWARES = [
  // Global (no `methods`): before every route middleware, a preflight too
  { matcher: `${APP_ENTRY_PATH}/*`, middlewares: [appEntryGate()] },
  {
    matcher: APP_ENTRY_PATHS.code,
    methods: ["POST" as const],
    middlewares: [
      rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_code, perEmail),
      rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_code_daily, perEmail),
    ],
  },
  {
    matcher: APP_ENTRY_PATHS.shops,
    methods: ["POST" as const],
    middlewares: [
      rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_shops, { failClosed: true }),
      rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_shops_email, perEmail),
      rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_shops_email_daily, perEmail),
    ],
  },
]

/** What the gate's rules use here (lib/app-entry/codes.ts): the stores, the mail, the shops. */
export function entryDeps(req: MedusaRequest): EntryDeps {
  const logger = loggerOf(req)
  return {
    store: entryCodeStore((error) => {
      logger?.error(`cp.app_entry_store_failed ${JSON.stringify({ err: codeSummary(error) })}`)
    }),
    emailHash: directoryEmailHash,
    codeHash: entryCodeHash,
    shopsOf: (emailHash) => entryShopsOf(req.scope, emailHash),
    send: async (email, code) => {
      const transport = emailTransport()
      if (!transport) {
        throw new Error("email transport off")
      }
      await transport.send(appEntryCodeEmail(email, code))
    },
    // adr/0094 Ek §8: read on every request, as the gate's switch is; unset: null for all
    reviewCodeHash: (emailHash) =>
      reviewCodeHashFor(appReviewOf(parseEnv(), directoryEmailHash), emailHash),
  }
}

/**
 * One audit row for the gate (`system`): the address only as a short keyed
 * name, the client's address as the audit log's keyed hash, counts or a
 * miss's kind only. Never waited on: its time would tell a known address apart.
 */
export function auditEntry(
  req: MedusaRequest,
  action:
    | "cp.app_entry.code_sent"
    | "cp.app_entry.shops_listed"
    | "cp.app_entry.code_missed"
    | "cp.app_entry.review_code_kept"
    | "cp.app_entry.review_shops_listed",
  emailHash: string,
  changes: { shops: number } | { miss: "wrong" | "burned" }
): void {
  const ip = req.ip ?? req.socket.remoteAddress
  req.scope
    .resolve<CpAuditModuleService>(CP_AUDIT_MODULE)
    .record({
      kind: "system",
      action,
      actor_type: "system",
      resource_type: "app_entry",
      resource_id: auditKeyOf(emailHash),
      changes,
      ip_hash: ip ? keyed("cp_audit_ip", ip) : null,
    })
    .catch((error: unknown) => {
      loggerOf(req)?.error(`cp.audit_write_failed ${JSON.stringify({ err: codeSummary(error) })}`)
    })
}
