/**
 * The app lock's rules (adr/0094 §9): after the app has been away for the
 * chosen minutes, the panel asks for Face ID / Touch ID / a fingerprint,
 * or the device's passcode, before it shows anything again. Pure, so the
 * timing is tested without a phone.
 */

/** Minutes away before the lock; 0 locks on every return. */
export const LOCK_AFTER_CHOICES = [0, 1, 5, 15, 30] as const

export const DEFAULT_LOCK_AFTER = 5

export interface AppLockSettings {
  enabled: boolean
  minutes: number
}

export const DEFAULT_APP_LOCK: AppLockSettings = { enabled: false, minutes: DEFAULT_LOCK_AFTER }

const MINUTE_MS = 60_000

/**
 * Whether coming back at `now` from `awayFrom` asks for the owner again.
 * A clock that went backwards locks too: the time away is unknown.
 */
export function needsUnlock(
  settings: AppLockSettings,
  awayFrom: number | null,
  now: number
): boolean {
  if (!settings.enabled || awayFrom === null) {
    return false
  }
  return now < awayFrom || now - awayFrom >= settings.minutes * MINUTE_MS
}

/** The saved settings, or the default when none or unreadable. */
export function parseAppLock(raw: string | null | undefined): AppLockSettings {
  if (!raw) {
    return DEFAULT_APP_LOCK
  }
  try {
    const value = JSON.parse(raw) as { enabled?: unknown; minutes?: unknown } | null
    const saved = value?.minutes
    const minutes =
      typeof saved === "number" && (LOCK_AFTER_CHOICES as readonly number[]).includes(saved)
        ? saved
        : DEFAULT_LOCK_AFTER
    return { enabled: value?.enabled === true, minutes }
  } catch {
    return DEFAULT_APP_LOCK
  }
}
