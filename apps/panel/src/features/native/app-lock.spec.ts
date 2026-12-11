import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_APP_LOCK, needsUnlock, parseAppLock } from "./app-lock"
import {
  appLockState,
  holdAppLock,
  onAppState,
  resetAppLockForTests,
  saveAppLockSettings,
  startAppLock,
  unlockApp,
} from "./app-lock-store"

const device = vi.hoisted(() => ({
  saved: null as string | null,
  appListener: null as ((state: { isActive: boolean }) => void) | null,
  security: { kind: "faceId", biometry: true, passcode: true },
  outcome: "ok",
}))

vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: vi.fn(() => Promise.resolve({ value: device.saved })),
    set: vi.fn(({ value }: { value: string }) => {
      device.saved = value
      return Promise.resolve()
    }),
  },
}))

vi.mock("@capacitor/app", () => ({
  App: {
    addListener: vi.fn((_event: string, listener: (state: { isActive: boolean }) => void) => {
      device.appListener = listener
      return Promise.resolve({ remove: () => Promise.resolve() })
    }),
  },
}))

vi.mock("./biometric", () => ({
  canVerify: (security: { biometry: boolean; passcode: boolean }) =>
    security.biometry || security.passcode,
  deviceSecurity: () => Promise.resolve(device.security),
  verifyOwner: () => Promise.resolve(device.outcome),
}))

const MIN = 60_000
const ON = { enabled: true, minutes: 5 }
const TEXTS = { reason: "Doğrulayın", cancel: "Vazgeç" }

describe("needsUnlock", () => {
  it("locks once the chosen minutes have passed away", () => {
    expect(needsUnlock(ON, 0, 5 * MIN)).toBe(true)
    expect(needsUnlock(ON, 0, 5 * MIN - 1)).toBe(false)
  })

  it("locks on every return when set to 0 minutes", () => {
    expect(needsUnlock({ enabled: true, minutes: 0 }, 1000, 1000)).toBe(true)
  })

  it("never locks when off or when the app never left", () => {
    expect(needsUnlock({ enabled: false, minutes: 0 }, 0, 60 * MIN)).toBe(false)
    expect(needsUnlock(ON, null, 60 * MIN)).toBe(false)
  })

  it("locks when the clock went backwards", () => {
    expect(needsUnlock(ON, 10 * MIN, 1 * MIN)).toBe(true)
  })
})

describe("parseAppLock", () => {
  it("reads a saved setting and falls back on anything else", () => {
    expect(parseAppLock('{"enabled":true,"minutes":15}')).toEqual({ enabled: true, minutes: 15 })
    expect(parseAppLock('{"enabled":true,"minutes":7}')).toEqual({ enabled: true, minutes: 5 })
    expect(parseAppLock("not json")).toEqual(DEFAULT_APP_LOCK)
    expect(parseAppLock(null)).toEqual(DEFAULT_APP_LOCK)
    expect(DEFAULT_APP_LOCK).toEqual({ enabled: false, minutes: 5 })
  })
})

describe("the app lock's state", () => {
  beforeEach(() => {
    resetAppLockForTests()
    device.saved = null
    device.appListener = null
    device.security = { kind: "faceId", biometry: true, passcode: true }
    device.outcome = "ok"
  })

  /** A started app with the lock already opened once (a cold start locks). */
  const running = async (settings: object | null) => {
    device.saved = settings ? JSON.stringify(settings) : null
    await startAppLock()
    if (appLockState().locked) {
      await unlockApp(TEXTS)
    }
  }

  it("locks a cold start only when the lock is on", async () => {
    device.saved = JSON.stringify(ON)
    await startAppLock()
    expect(appLockState()).toMatchObject({ locked: true, settings: ON, covered: false })
    resetAppLockForTests()
    device.saved = null
    await startAppLock()
    expect(appLockState()).toMatchObject({ locked: false, settings: DEFAULT_APP_LOCK })
  })

  it("asks again after five minutes away, not after four", async () => {
    await running(ON)
    onAppState(false, 0)
    expect(appLockState().covered).toBe(true)
    onAppState(true, 4 * MIN)
    expect(appLockState()).toMatchObject({ locked: false, covered: false })
    onAppState(false, 10 * MIN)
    onAppState(true, 15 * MIN)
    expect(appLockState().locked).toBe(true)
  })

  it("hears the app through Capacitor's app state", async () => {
    await running({ enabled: true, minutes: 0 })
    expect(device.appListener).toBeTypeOf("function")
    device.appListener?.({ isActive: false })
    device.appListener?.({ isActive: true })
    expect(appLockState().locked).toBe(true)
  })

  it("never locks or covers when the lock is off", async () => {
    await running(null)
    onAppState(false, 0)
    expect(appLockState().covered).toBe(false)
    onAppState(true, 60 * MIN)
    expect(appLockState().locked).toBe(false)
  })

  it("ignores the trips to the background the app makes itself", async () => {
    await running({ enabled: true, minutes: 0 })
    const release = holdAppLock()
    onAppState(false, 0)
    onAppState(true, 10 * MIN)
    release()
    expect(appLockState()).toMatchObject({ locked: false, covered: false })
  })

  it("stays locked when the prompt is refused or closed", async () => {
    device.saved = JSON.stringify(ON)
    await startAppLock()
    device.outcome = "failed"
    await expect(unlockApp(TEXTS)).resolves.toBe("failed")
    expect(appLockState()).toMatchObject({ locked: true, failed: true, verifying: false })
    device.outcome = "cancelled"
    await unlockApp(TEXTS)
    expect(appLockState()).toMatchObject({ locked: true, failed: false })
    device.outcome = "ok"
    await unlockApp(TEXTS)
    expect(appLockState().locked).toBe(false)
  })

  it("turns the lock off when the device has no way to prove its owner", async () => {
    device.saved = JSON.stringify(ON)
    await startAppLock()
    device.security = { kind: "none", biometry: false, passcode: false }
    await expect(unlockApp(TEXTS)).resolves.toBe("turned-off")
    expect(appLockState().locked).toBe(false)
    expect(parseAppLock(device.saved)).toEqual({ enabled: false, minutes: 5 })
  })

  it("keeps the setting on the device", async () => {
    await running(null)
    await saveAppLockSettings({ enabled: true, minutes: 15 })
    expect(parseAppLock(device.saved)).toEqual({ enabled: true, minutes: 15 })
    expect(appLockState().settings).toEqual({ enabled: true, minutes: 15 })
  })
})
