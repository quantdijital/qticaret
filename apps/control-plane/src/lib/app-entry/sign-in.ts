import type { AppEntrySignedInShop } from "@qticaret/types/control-plane"
import type { ShopAnswer } from "./shop-sign-in"
import type { EntryTarget } from "./shops"

/**
 * The one-step sign-in's rules (adr/0094 Ek 2026-12-11b), apart from HTTP
 * so a unit test holds them: the address's candidate shops (the staff
 * directory's) are each asked to check the password, all at once; every
 * shop that said yes is listed with its handoff. Anything else (no
 * candidate, every one said no, none answered) is one and the same miss:
 * the caller answers it alike, after the same minimum time.
 *
 * The password goes only to the shops this address works for, signed and
 * over the internal network (shop-sign-in.ts); it is never kept here.
 */

export interface SignInDeps {
  /** The address's keyed hash (`directoryEmailHash`). */
  emailHash: (email: string) => string
  /** The open shops the address is on the staff of (shops.ts). */
  targetsOf: (emailHash: string) => Promise<EntryTarget[]>
  /** Every target asked, in its order (shop-sign-in.ts); never throws. */
  ask: (
    targets: readonly EntryTarget[],
    credentials: { email: string; password: string }
  ) => Promise<ShopAnswer[]>
}

/** Every answer of the gate takes at least this long: a shop's password check and the network fit in it. */
export const APP_ENTRY_SIGN_IN_MIN_MS = 1_500

export interface SignInTally {
  candidates: number
  signedIn: number
  refused: number
  errors: string[]
}

export type SignInResult =
  | { ok: true; shops: AppEntrySignedInShop[]; tally: SignInTally }
  | { ok: false; tally: SignInTally }

export async function signInEntry(
  deps: SignInDeps,
  credentials: { email: string; password: string }
): Promise<SignInResult> {
  const targets = await deps.targetsOf(deps.emailHash(credentials.email))
  const tally: SignInTally = { candidates: targets.length, signedIn: 0, refused: 0, errors: [] }
  if (targets.length === 0) {
    return { ok: false, tally }
  }
  const answers = await deps.ask(targets, credentials)
  const shops: AppEntrySignedInShop[] = []
  targets.forEach((target, index) => {
    const answer = answers[index] ?? { outcome: "error", reason: "missing" }
    if (answer.outcome === "signed_in") {
      tally.signedIn += 1
      shops.push({ ...target.shop, handoff: answer.handoff, mfa_required: answer.mfa_required })
    } else if (answer.outcome === "refused") {
      tally.refused += 1
    } else {
      tally.errors.push(answer.reason)
    }
  })
  return shops.length > 0 ? { ok: true, shops, tally } : { ok: false, tally }
}
