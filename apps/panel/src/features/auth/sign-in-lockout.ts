import type { TFunction } from "i18next"

/** The backend's key for a staff login locked after failed sign-ins (adr/0091 Ek 2026-12-02 §4.3). */
export const SIGN_IN_LOCKOUT = "staff.sign_in_lockout"

/**
 * "Çok fazla hatalı deneme. X dakika sonra yeniden deneyin." for a sign-in
 * refused by the lockout, the wait from its `retry_after` (seconds) in
 * whole minutes; null for any other failure.
 */
export function lockoutText(t: TFunction, error: unknown): string | null {
  const failure = error as { code?: unknown; retry_after?: unknown } | null
  if (failure?.code !== SIGN_IN_LOCKOUT) {
    return null
  }
  const seconds = typeof failure.retry_after === "number" ? failure.retry_after : 60
  return t("signInLockout.message", { count: Math.max(1, Math.ceil(seconds / 60)) })
}
