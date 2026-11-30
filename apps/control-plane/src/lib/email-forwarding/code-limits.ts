import type { EmailForwardingRefusal } from "@qticaret/types/control-plane"
import { CODE_MAX_ATTEMPTS, codeMatches } from "./codes"

/**
 * A target's code, counted where it cannot be raced (docs/27 M6, review
 * O1, O2). Each count is one statement under its cap in the control
 * plane's database (`email_forward_counter`, the target row):
 *
 * - code e-mails: at most `CODE_SENDS_PER_ADDRESS` a day to one address
 *   and `CODE_SENDS_PER_SHOP` a day from one shop;
 * - attempts: at most `CODE_MAX_ATTEMPTS` per code (a new code starts
 *   again) and `CODE_ATTEMPTS_PER_ADDRESS` a day per address in all.
 *
 * Counted by the address's keyed hash, so removing a target and adding it
 * again goes on counting the same day. An attempt is taken before the
 * code is compared: two at once are two.
 */

export const CODE_SENDS_PER_ADDRESS = 5
export const CODE_SENDS_PER_SHOP = 10
export const CODE_ATTEMPTS_PER_ADDRESS = 15

interface CounterKey {
  tenantId: string
  scope: string
  day: string
}

/** The `email_sending` module's part these use. */
export interface CodeCounters {
  takeForwardCount: (key: CounterKey, cap: number) => Promise<number | null>
  giveBackForwardCount: (key: CounterKey) => Promise<void>
  takeCodeAttempt: (input: {
    tenantId: string
    targetId: string
    max: number
  }) => Promise<{ code_hash: string | null; code_expires_at: Date | string | null } | null>
}

const dayOf = (now: Date) => now.toISOString().slice(0, 10)

/** One code e-mail to this address from this shop today, or `code_limit`. */
export async function takeCodeSend(
  counters: CodeCounters,
  input: { tenantId: string; addressHash: string; now: Date }
): Promise<EmailForwardingRefusal | null> {
  const day = dayOf(input.now)
  const shop = { tenantId: input.tenantId, scope: "codes", day }
  if ((await counters.takeForwardCount(shop, CODE_SENDS_PER_SHOP)) === null) {
    return "code_limit"
  }
  const address = { tenantId: input.tenantId, scope: `codes:${input.addressHash}`, day }
  if ((await counters.takeForwardCount(address, CODE_SENDS_PER_ADDRESS)) === null) {
    await counters.giveBackForwardCount(shop)
    return "code_limit"
  }
  return null
}

export type CodeCheck = { kind: "verified" } | { kind: "refused"; reason: EmailForwardingRefusal }

/**
 * One attempt at a target's code: the day's attempt for its address, then
 * the code's own (both taken first), then the comparison of the hashes.
 */
export async function checkCode(
  counters: CodeCounters,
  input: {
    tenantId: string
    targetId: string
    addressHash: string
    /** The typed code's keyed hash. */
    typedHash: string
    now: Date
  }
): Promise<CodeCheck> {
  const refused = (reason: EmailForwardingRefusal): CodeCheck => ({ kind: "refused", reason })
  const day = {
    tenantId: input.tenantId,
    scope: `attempts:${input.addressHash}`,
    day: dayOf(input.now),
  }
  if ((await counters.takeForwardCount(day, CODE_ATTEMPTS_PER_ADDRESS)) === null) {
    return refused("code_limit")
  }
  const held = await counters.takeCodeAttempt({
    tenantId: input.tenantId,
    targetId: input.targetId,
    max: CODE_MAX_ATTEMPTS,
  })
  if (!held) {
    return refused("code_attempts")
  }
  const expires = held.code_expires_at === null ? null : new Date(held.code_expires_at)
  if (!held.code_hash || !expires || expires <= input.now) {
    return refused("code_expired")
  }
  return codeMatches(held.code_hash, input.typedHash)
    ? { kind: "verified" }
    : refused("code_invalid")
}
