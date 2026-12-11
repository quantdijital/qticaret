import { randomInt } from "node:crypto"
import { safeEqual } from "@qticaret/server-kit"
import { APP_ENTRY_CODE_MAX_TRIES, APP_ENTRY_CODE_TTL_MS } from "@qticaret/types/control-plane"
import type { AppEntryShop } from "@qticaret/types/control-plane"
import type { EntryCodeStore } from "./code-store"

/**
 * The entry gate's rules (adr/0094 Ek 2026-12-11 §5), apart from HTTP so
 * a unit test holds them: a code goes only to an address some open shop
 * reported as its staff's; the caller answers the same either way (the
 * route's fixed answer and minimum time). A code is six digits, ten
 * minutes, five tries, used once; any wrong one answers alike.
 */

export interface EntryDeps {
  store: EntryCodeStore
  /** The address's keyed hash (`directoryEmailHash`). */
  emailHash: (email: string) => string
  /** A code's keyed hash, bound to the address's (`entryCodeHash`). */
  codeHash: (emailHash: string, code: string) => string
  /** The open shops whose staff the address is in (shops.ts). */
  shopsOf: (emailHash: string) => Promise<AppEntryShop[]>
  /** The code's e-mail, to the address as typed (lib/mail/app-entry-code.ts). */
  send: (email: string, code: string) => Promise<void>
  newCode?: () => string
  /**
   * App Review's fixed code (adr/0094 Ek §8, review.ts): its hash for the
   * one configured address, null for every other one. Absent or null: the
   * mailed code, as always.
   */
  reviewCodeHash?: (emailHash: string) => string | null
}

/** Every gate answer takes at least this long: a known address answers no faster than an unknown one. */
export const APP_ENTRY_MIN_MS = 500

/** Six digits, every one equally likely (`randomInt`, the CSPRNG). */
export const newEntryCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0")

export type CodeRequest =
  | { outcome: "no_shop" }
  /** `delivery` settles once the e-mail left (true) or failed (false); never awaited by the route. */
  | { outcome: "sent"; shops: number; delivery: Promise<boolean> }
  /** App Review's address: its fixed code waits as a mailed one would; nothing is sent. */
  | { outcome: "review"; shops: number }

/**
 * A code asked for: the same reads for every address; for one that is an
 * open shop's staff, a fresh code kept (its hash) and mailed. The mail is
 * not waited for: its time would tell a known address from an unknown one.
 * App Review's address (adr/0094 Ek §8) gets its fixed code's hash kept
 * instead, under the same ten minutes and five tries, and no mail.
 */
export async function requestEntryCode(deps: EntryDeps, email: string): Promise<CodeRequest> {
  const emailHash = deps.emailHash(email)
  const shops = await deps.shopsOf(emailHash)
  if (shops.length === 0) {
    return { outcome: "no_shop" }
  }
  const reviewHash = deps.reviewCodeHash?.(emailHash) ?? null
  if (reviewHash !== null) {
    await deps.store.put(emailHash, reviewHash, APP_ENTRY_CODE_TTL_MS)
    return { outcome: "review", shops: shops.length }
  }
  const code = (deps.newCode ?? newEntryCode)()
  await deps.store.put(emailHash, deps.codeHash(emailHash, code), APP_ENTRY_CODE_TTL_MS)
  const delivery = deps.send(email, code).then(
    () => true,
    () => false
  )
  return { outcome: "sent", shops: shops.length, delivery }
}

/**
 * Why a try failed, for the gate's own log and audit only (PR #736 review
 * D2); the caller answers every one alike. `none`: no code waits (never
 * sent, expired, used up, gone past its tries); `wrong`: a waiting code
 * was missed; `burned`: missed on its last try, so the code is gone.
 */
export type CodeMiss = "none" | "wrong" | "burned"

/** `review`: opened by App Review's fixed code (adr/0094 Ek §8), for the audit log. */
export type CodeCheck =
  { ok: true; shops: AppEntryShop[]; review: boolean } | { ok: false; miss: CodeMiss }

/**
 * A code tried: the address's open shops for its right code (then used
 * up); `ok: false` alike for a wrong, expired, used-up or never-sent code.
 * Every try counts, a right one too; a code missed five times is gone.
 */
export async function verifyEntryCode(
  deps: EntryDeps,
  email: string,
  code: string
): Promise<CodeCheck> {
  const emailHash = deps.emailHash(email)
  const expected = deps.codeHash(emailHash, code)
  const stored = await deps.store.take(emailHash, APP_ENTRY_CODE_MAX_TRIES)
  if (stored === null) {
    return { ok: false, miss: "none" }
  }
  if (!safeEqual(stored.hash, expected)) {
    if (stored.tries < APP_ENTRY_CODE_MAX_TRIES) {
      return { ok: false, miss: "wrong" }
    }
    // Only the code this try saw: a new one asked for since is kept
    await deps.store.drop(emailHash, stored.hash)
    return { ok: false, miss: "burned" }
  }
  await deps.store.drop(emailHash, stored.hash)
  const reviewHash = deps.reviewCodeHash?.(emailHash) ?? null
  const review = reviewHash !== null && safeEqual(stored.hash, reviewHash)
  return { ok: true, shops: await deps.shopsOf(emailHash), review }
}
