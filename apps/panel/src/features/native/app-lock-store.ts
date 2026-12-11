import { useSyncExternalStore } from "react"
import { DEFAULT_APP_LOCK, needsUnlock, parseAppLock } from "./app-lock"
import type { AppLockSettings } from "./app-lock"
import { canVerify, deviceSecurity, verifyOwner } from "./biometric"
import type { VerifyOutcome, VerifyTexts } from "./biometric"

/**
 * The app lock's state for the whole app (adr/0094 §9): one listener on
 * the app going to and coming from the background, the setting kept on
 * the device (Capacitor Preferences: a WebView's storage may be cleared),
 * and whether the panel is locked or only covered. Module-level, so the
 * lock holds when the shell's layout changes (app shell ↔ full screen).
 */

export interface AppLockState {
  /** Null until read from the device. */
  settings: AppLockSettings | null
  /** The owner must prove themselves before the panel shows again. */
  locked: boolean
  /** Hidden while away (the app switcher's snapshot), or while the setting loads. */
  covered: boolean
  verifying: boolean
  /** The last try was refused (not merely closed). */
  failed: boolean
}

const KEY = "qt.app-lock"

let state: AppLockState = {
  settings: null,
  locked: false,
  covered: false,
  verifying: false,
  failed: false,
}
let awayFrom: number | null = null
let holds = 0
let started = false
const listeners = new Set<() => void>()

function update(next: Partial<AppLockState>) {
  state = { ...state, ...next }
  for (const listener of listeners) {
    listener()
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const appLockState = (): AppLockState => state

export function useAppLock(): AppLockState {
  return useSyncExternalStore(subscribe, appLockState)
}

/**
 * The app goes to the background for its own reasons (the camera
 * scanner, a permission prompt, the Face ID sheet): not a time away.
 * Returns the release.
 */
export function holdAppLock(): () => void {
  holds++
  let released = false
  return () => {
    if (!released) {
      released = true
      holds--
    }
  }
}

/** The app left (`false`) or came back (`true`). */
export function onAppState(isActive: boolean, now = Date.now()): void {
  if (holds > 0) {
    return
  }
  const settings = state.settings
  if (!isActive) {
    awayFrom = now
    if (settings?.enabled) {
      update({ covered: true })
    }
    return
  }
  const lock = settings ? needsUnlock(settings, awayFrom, now) : false
  awayFrom = null
  update({ covered: false, locked: state.locked || lock, failed: lock ? false : state.failed })
}

/** Once per app run: read the setting, lock a cold start, listen to the app's state. */
export async function startAppLock(): Promise<void> {
  if (started) {
    return
  }
  started = true
  update({ covered: true })
  let settings = DEFAULT_APP_LOCK
  try {
    const { Preferences } = await import("@capacitor/preferences")
    settings = parseAppLock((await Preferences.get({ key: KEY })).value)
  } catch {
    // Unreadable: the default (off), as on a first run
  }
  update({ settings, locked: settings.enabled, covered: false })
  const { App } = await import("@capacitor/app")
  await App.addListener("appStateChange", ({ isActive }) => {
    onAppState(isActive)
  })
}

export async function saveAppLockSettings(next: AppLockSettings): Promise<void> {
  const { Preferences } = await import("@capacitor/preferences")
  await Preferences.set({ key: KEY, value: JSON.stringify(next) })
  update({ settings: next })
}

/** Asks the device for its owner without the prompt itself counting as leaving. */
export async function confirmOwner(texts: VerifyTexts): Promise<VerifyOutcome> {
  const release = holdAppLock()
  try {
    return await verifyOwner(texts)
  } finally {
    release()
  }
}

export type UnlockOutcome = VerifyOutcome | "turned-off"

/**
 * Opens the lock with the owner's Face ID, fingerprint or passcode. A
 * device left with no way to prove its owner (passcode removed) cannot
 * be locked: the setting is turned off and the panel opens.
 */
export async function unlockApp(texts: VerifyTexts): Promise<UnlockOutcome | null> {
  if (state.verifying) {
    return null
  }
  update({ verifying: true, failed: false })
  try {
    if (!canVerify(await deviceSecurity())) {
      await saveAppLockSettings({ ...(state.settings ?? DEFAULT_APP_LOCK), enabled: false })
      update({ locked: false })
      return "turned-off"
    }
    const outcome = await confirmOwner(texts)
    update(outcome === "ok" ? { locked: false } : { failed: outcome !== "cancelled" })
    return outcome
  } catch {
    update({ failed: true })
    return "failed"
  } finally {
    update({ verifying: false })
  }
}

/** Tests only: a fresh app run. */
export function resetAppLockForTests(): void {
  state = { settings: null, locked: false, covered: false, verifying: false, failed: false }
  awayFrom = null
  holds = 0
  started = false
  listeners.clear()
}
