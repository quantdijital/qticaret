import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { checkChallenge, issueChallenge, parseKey } from "@qticaret/server-kit"
import { parseEnv } from "../../lib/env"
import { clientBucket, sharedRateLimitStore } from "./rate-limit"
import { rejectRequest } from "./request"

/**
 * The app entry gate's proof of work (adr/0094 Ek 2026-12-11b, security
 * review H1): the gate answers whether an address and a password are a
 * team member's somewhere, so every sign-in first costs the client a proof
 * as hard as the one the shop asks of the app in Turnstile's stead
 * (`APP_FALLBACK_BITS`, the backend's staff-app-fallback.ts): 428
 * `fraud.challenge_required` with a challenge bound to the client's
 * address, then the same request with `X-Challenge: <token>.<nonce>`.
 * Each solution counts once. Asked before the per e-mail limits, so a
 * request with no proof spends no one's tries. Turnstile cannot run in
 * the app; App Attest / Play Integrity is the later, stronger gate.
 */

export const APP_ENTRY_PROOF_SCOPE = "app_entry"
/** As the shop's app path asks (staff-app-fallback.ts): about two million tries. */
export const APP_ENTRY_PROOF_BITS = 21
export const APP_ENTRY_PROOF_HEADER = "x-challenge"
/**
 * The integration tests' difficulty: their requests run in the server's own
 * process, and a 21-bit proof solved there for every sign-in holds the
 * server up for seconds. Only with NODE_ENV=test and an integration
 * TEST_TYPE (never set on a deployed control plane).
 */
export const APP_ENTRY_PROOF_TEST_BITS = 12

export function appEntryProofBits(env: NodeJS.ProcessEnv = process.env): number {
  return env["NODE_ENV"] === "test" && (env["TEST_TYPE"] ?? "").startsWith("integration")
    ? APP_ENTRY_PROOF_TEST_BITS
    : APP_ENTRY_PROOF_BITS
}

let key: Buffer | undefined
const keyOf = (): Buffer => (key ??= parseKey(parseEnv().CP_HASH_KEY, "CP_HASH_KEY"))

export interface AppEntryProofOptions {
  hashKey?: () => Buffer
  now?: () => number
}

/** Whether the request carries a good, unused solution bound to its client. */
async function proven(
  req: MedusaRequest,
  hashKey: Buffer,
  bind: string,
  now: number,
  bits: number
): Promise<boolean> {
  const header = req.headers[APP_ENTRY_PROOF_HEADER]
  if (typeof header !== "string") {
    return false
  }
  const check = checkChallenge(header, APP_ENTRY_PROOF_SCOPE, hashKey, now, bits, bind)
  if (!check.ok) {
    return false
  }
  // Once: its salt is kept until the challenge lapses
  const used = await sharedRateLimitStore(req).hit(
    `fraud:challenge:used:${APP_ENTRY_PROOF_SCOPE}:${check.key}`,
    Math.max(1000, check.until - now)
  )
  return used.count === 1
}

export function requireAppEntryProof(options: AppEntryProofOptions = {}) {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    try {
      const hashKey = (options.hashKey ?? keyOf)()
      const now = options.now?.() ?? Date.now()
      const bind = clientBucket(req)
      const bits = appEntryProofBits()
      if (await proven(req, hashKey, bind, now, bits)) {
        next()
        return
      }
      rejectRequest(
        req,
        res,
        428,
        {
          type: "not_allowed",
          message: "fraud.challenge_required",
          challenge: issueChallenge(APP_ENTRY_PROOF_SCOPE, hashKey, bits, now, bind),
        },
        "app_entry_proof"
      )
    } catch (error) {
      next(error)
    }
  }
}
