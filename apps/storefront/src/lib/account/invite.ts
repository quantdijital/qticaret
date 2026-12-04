import "server-only"
import { claimMigration } from "./auth"

/**
 * A migration invite's key (F14 G6, adr/0042 §6) as the storefront takes
 * it from a link (`?davet=`): the sign-up page's check, the cookie's too
 * (`session.ts`). Anything else is ignored, never echoed. The key itself
 * is checked by the backend (signed, single use, bound to the moved
 * record and the login's e-mail); it is never logged here.
 */
const INVITE_KEY = /^[\w.-]{1,200}$/

/** The invite's key from a query value or a form field; null when it is not one. */
export const inviteOf = (value: unknown): string | null =>
  typeof value === "string" && INVITE_KEY.test(value) ? value : null

/** The account page's notice after a claim (`/hesap?davet=`): taken, or not. */
export const CLAIM_NOTICE = { taken: "tasindi", failed: "olmadi" } as const

/** The old shop's records claimed for the signed-in account: whether it worked. */
export async function claimInvite(key: string, token: string): Promise<boolean> {
  try {
    await claimMigration(key, token)
    return true
  } catch {
    // Used, expired or another address's: the account page says it did not work
    return false
  }
}
