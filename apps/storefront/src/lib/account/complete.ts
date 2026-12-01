import "server-only"
import { createCustomer, refreshToken } from "./auth"
import { accountError } from "./errors"
import { claimsOf } from "./session"

/** The password was right and the address confirmed, yet no account could be had. */
export const ACCOUNT_UNAVAILABLE = "account.account_unavailable"
/** A login behind a second step (a staff member's 2FA): the storefront has no such step. */
export const ACCOUNT_MFA = "account.mfa_unsupported"

/**
 * A sign-in key that names a customer, or the refusal in words' key.
 *
 * A login can exist without a customer behind it: a staff member's own
 * address (Medusa's e-mail login is one identity for the panel and the
 * shop), or a sign-up cut off between the login and its account. Such a
 * key is accepted by the sign-in and refused by every account page, so it
 * would return the shopper to the form without a word. Medusa's own answer
 * for an existing login (its "identity already exists" guide): the login's
 * key opens the account at `POST /store/customers` (its
 * `createCustomerAccountWorkflow`; the e-mail comes from the login there,
 * `registrationEmailFromIdentity`), then a refresh names it.
 *
 * Only called with a key from a sign-in whose address is confirmed (before
 * that the backend answers `verification_required`). A login unlinked on
 * purpose (a wholesale take-over's leftover, a closed account kept for
 * staff) is refused by Medusa's workflow and stays without one; a login
 * whose second step is pending opens nothing.
 */
export async function accountToken(
  token: string
): Promise<{ token: string } | { refused: string }> {
  const claims = claimsOf(token)
  if (claims.actor_id) {
    return { token }
  }
  if (claims.mfa_enabled && !claims.mfa_challenge_completed_at) {
    return { refused: ACCOUNT_MFA }
  }
  try {
    await createCustomer(token, {})
    const fresh = await refreshToken(token)
    return claimsOf(fresh).actor_id ? { token: fresh } : { refused: ACCOUNT_UNAVAILABLE }
  } catch (error) {
    return { refused: accountError(error, ACCOUNT_UNAVAILABLE) }
  }
}
