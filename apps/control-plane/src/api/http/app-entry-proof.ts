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
  now: number
): Promise<boolean> {
  const header = req.headers[APP_ENTRY_PROOF_HEADER]
  if (typeof header !== "string") {
    return false
  }
  const check = checkChallenge(
    header,
    APP_ENTRY_PROOF_SCOPE,
    hashKey,
    now,
    APP_ENTRY_PROOF_BITS,
    bind
  )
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
      if (await proven(req, hashKey, bind, now)) {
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
          challenge: issueChallenge(
            APP_ENTRY_PROOF_SCOPE,
            hashKey,
            APP_ENTRY_PROOF_BITS,
            now,
            bind
          ),
        },
        "app_entry_proof"
      )
    } catch (error) {
      next(error)
    }
  }
}
