import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { codeSummary } from "@qticaret/server-kit"
import { APP_ENTRY_PATHS, parseStaffAppOrigins } from "@qticaret/types/control-plane"
import { auditKeyOf, directoryEmailHash } from "../../lib/app-entry/email-hash"
import type { SignInDeps } from "../../lib/app-entry/sign-in"
import { askShop, signShopCalls } from "../../lib/app-entry/shop-sign-in"
import { entryTargetsOf } from "../../lib/app-entry/shops"
import { parseEnv } from "../../lib/env"
import { pushPolicy } from "../../lib/fleet/push-target"
import { APP_ENTRY_PATH } from "../../lib/route-allowlist"
import { CP_RATE_LIMIT_PROFILES } from "../../lib/rate-limit-profiles"
import { withActiveSigner } from "../../lib/vault/signing"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import type CpAuditModuleService from "../../modules/cp-audit/service"
import { APP_ENTRY_PROOF_HEADER, requireAppEntryProof } from "./app-entry-proof"
import { keyed } from "./caller"
import { rateLimit } from "./rate-limit"
import { loggerOf, rejectRequest } from "./request"

/**
 * The staff app's entry gate (adr/0094 Ek 2026-12-11 §5, Ek 2026-12-11b):
 * one public route under `/public/app-entry`, before anyone has signed in
 * anywhere. Off (404) while `STAFF_APP_ORIGINS` is unset. Its CORS answers
 * the app's own origins only and never carries credentials (no cookie is
 * read here); a browser request from any other origin is refused. A
 * request with no Origin (the app's native HTTP) passes, counted like any other.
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
      res.setHeader("Access-Control-Allow-Headers", `content-type, ${APP_ENTRY_PROOF_HEADER}`)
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
 * The gate's middlewares, in order: the switch and CORS, the limit per
 * address (20 in 15 minutes), the proof of work (app-entry-proof.ts), then
 * the limits per e-mail from every address (10 an hour, 30 a day; adr/0094
 * Ek 2026-12-11b), counted for every proven request whether or not the
 * address is anyone's: a 429 only staff addresses reach would tell them
 * apart. They bound password guessing at the gate on top of each shop's
 * own lockout; a store that fails refuses (503), never lets a try through
 * uncounted (PR #746 review). The proof comes before the e-mail limits so
 * that spending a stranger's tries costs work too.
 */
const perEmail = { identity: appEntryEmailOf, failClosed: true }

/** The gate's proof of work (app-entry-proof.ts), one instance for the route. */
export const appEntryProof = requireAppEntryProof()

export const APP_ENTRY_ROUTE_MIDDLEWARES = [
  // Global (no `methods`): before every route middleware, a preflight too
  { matcher: `${APP_ENTRY_PATH}/*`, middlewares: [appEntryGate()] },
  {
    matcher: APP_ENTRY_PATHS.signIn,
    methods: ["POST" as const],
    middlewares: [
      rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_sign_in, { failClosed: true }),
      appEntryProof,
      rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_sign_in_email, perEmail),
      rateLimit(() => CP_RATE_LIMIT_PROFILES.app_entry_sign_in_email_daily, perEmail),
    ],
  },
]

/**
 * What the sign-in's rules use here (lib/app-entry/sign-in.ts): the
 * directory's shops, and each asked over the internal network with one
 * signature each, made with the active key opened once for them all.
 */
export function signInDeps(req: MedusaRequest): SignInDeps {
  return {
    emailHash: directoryEmailHash,
    targetsOf: (emailHash) => entryTargetsOf(req.scope, emailHash),
    ask: async (targets, credentials) => {
      const policy = pushPolicy()
      const calls = await withActiveSigner(req.scope, (signer) =>
        Promise.resolve(signShopCalls(targets, credentials, signer, policy))
      )
      return Promise.all(calls.map((call) => askShop(call)))
    },
  }
}

/**
 * One audit row for the gate (`system`): the address only as a short keyed
 * name, the client's address as the audit log's keyed hash, counts only.
 * Never waited on: its time would tell a known address apart.
 */
export function auditEntry(
  req: MedusaRequest,
  action: "cp.app_entry.signed_in" | "cp.app_entry.sign_in_missed",
  emailHash: string,
  changes: { candidates: number; signed_in: number; refused: number; errors: number }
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
