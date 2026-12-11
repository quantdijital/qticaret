import { randomBytes } from "node:crypto"
import { hashPii, parseKey } from "@qticaret/server-kit"
import { STAFF_APP_HANDOFF } from "@qticaret/types/control-plane"
import { registerProcessCache } from "../../cache/process-caches"
import { parseEnv } from "../../env"

/**
 * The one-step sign-in's handoff (adr/0094 Ek 2026-12-11b): `qth1.` and
 * 256 random bits, made here when the control plane's signed request
 * proved a member's password, handed to the app through the control plane
 * and redeemed here once. Only its keyed hash is stored; a redemption
 * finds it by that hash with SQL equality (as a refresh token's, tokens.ts).
 */

const PREFIX = "qth1"

let hashKey: Buffer | undefined
// Read from the environment; a test that changes PII_HASH_KEY reads it again
registerProcessCache(() => {
  hashKey = undefined
})
const keyOf = () => (hashKey ??= parseKey(parseEnv().PII_HASH_KEY, "PII_HASH_KEY"))

/** A fresh handoff. */
export function newHandoff(): string {
  const handoff = `${PREFIX}.${randomBytes(32).toString("base64url")}`
  if (!STAFF_APP_HANDOFF.test(handoff)) {
    // 32 bytes are always 43 base64url characters; said here so a change cannot slip by
    throw new Error("staff_app: a handoff out of its contract's shape")
  }
  return handoff
}

/** The keyed hash a handoff is stored and found by. */
export function handoffHash(handoff: string, key: Buffer = keyOf()): string {
  return hashPii(handoff, key, "staff-app-handoff")
}
