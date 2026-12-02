import type { TFunction } from "i18next"
import { codeOf, isApiError } from "@/lib/api"

/** The control plane's key for a login locked after failed sign-ins (adr/0091 Ek 2026-12-02 §4.3). */
export const SIGN_IN_LOCKOUT = "cp.sign_in_lockout"

/**
 * "Çok fazla hatalı deneme. X dakika sonra yeniden deneyin." for a sign-in
 * refused by the lockout, the wait from `Retry-After` in whole minutes;
 * null for any other failure.
 */
export function lockoutText(t: TFunction, error: unknown): string | null {
  if (codeOf(error) !== SIGN_IN_LOCKOUT) {
    return null
  }
  const seconds = (isApiError(error) ? error.retryAfter : null) ?? 60
  return t("signInLockout.message", { count: Math.max(1, Math.ceil(seconds / 60)) })
}
