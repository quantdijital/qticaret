import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { readAppDevice, writeAppDevice } from "./app-device"
import {
  AppPushError,
  appPushPermission,
  askAppPushPermission,
  enableAppPush,
  forgetAppDevice,
  isUnconfigured,
  refreshAppToken,
  renewAppDevice,
} from "./app-push"
import { forgetThisDevice } from "./forget-device"

const fetchMock = vi.hoisted(() => vi.fn())
const env = vi.hoisted(() => ({ native: true, platform: "ios" }))
const store = vi.hoisted(() => new Map<string, string>())
const plugin = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  getToken: vi.fn(),
  deleteToken: vi.fn(),
  subscribeToTopic: vi.fn(),
  removeAllDeliveredNotifications: vi.fn(),
}))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/native/platform", () => ({
  isNativeApp: () => env.native,
  nativePlatform: () => env.platform,
}))
// As Capacitor's plugin object: every name is a method, `then` too, and one the phone
// does not have fails without settling what called it (a promise resolved with the
// plugin would wait for ever)
vi.mock("@capacitor-firebase/messaging", () => ({
  FirebaseMessaging: new Proxy(plugin, {
    get: (target, name: string) =>
      name in target
        ? target[name as keyof typeof target]
        : () => Promise.reject(new Error(`"FirebaseMessaging.${name}()" is not implemented`)),
  }),
}))
vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: ({ key }: { key: string }) => Promise.resolve({ value: store.get(key) ?? null }),
    set: ({ key, value }: { key: string; value: string }) => {
      store.set(key, value)
      return Promise.resolve()
    },
    remove: ({ key }: { key: string }) => {
      store.delete(key)
      return Promise.resolve()
    },
  },
}))

const BASE = "/admin/staff/me/push-devices"
const TOKEN = `${"a".repeat(40)}:APA91b${"B".repeat(100)}`
const NEW_TOKEN = `${"c".repeat(40)}:APA91b${"D".repeat(100)}`

function answer(deviceId = "spd_1") {
  fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
    if (url === BASE && init?.method === "POST") {
      return Promise.resolve({ device: { id: deviceId } })
    }
    return Promise.resolve({ id: url.split("/").pop(), deleted: true })
  })
}

describe("store app push (adr/0094 §9)", () => {
  beforeEach(() => {
    env.native = true
    env.platform = "ios"
    store.clear()
    fetchMock.mockReset()
    for (const mock of Object.values(plugin)) {
      mock.mockReset()
    }
    plugin.checkPermissions.mockResolvedValue({ receive: "granted" })
    plugin.requestPermissions.mockResolvedValue({ receive: "granted" })
    plugin.getToken.mockResolvedValue({ token: TOKEN })
    plugin.deleteToken.mockResolvedValue(undefined)
    answer()
  })

  it("reads the permission without ever making the plugin a promise's value", async () => {
    // Capacitor's plugin answers `then`: awaited as a value, it never settled
    plugin.checkPermissions.mockResolvedValue({ receive: "prompt" })
    await expect(appPushPermission()).resolves.toBe("prompt")
  })

  it("asks the permission only while never asked", async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: "prompt" })
    await expect(askAppPushPermission()).resolves.toBe("granted")
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1)

    plugin.requestPermissions.mockClear()
    plugin.checkPermissions.mockResolvedValue({ receive: "denied" })
    await expect(askAppPushPermission()).resolves.toBe("denied")
    expect(plugin.requestPermissions).not.toHaveBeenCalled()
  })

  it("registers this phone's FCM token as a kind fcm device and keeps whose it is", async () => {
    await enableAppPush("user_1")
    expect(fetchMock).toHaveBeenCalledWith(BASE, {
      method: "POST",
      body: { kind: "fcm", token: TOKEN, platform: "ios", label: "iPhone · Uygulama" },
    })
    await expect(readAppDevice()).resolves.toEqual({
      user_id: "user_1",
      device_id: "spd_1",
      token: TOKEN,
    })
    // Never a topic (README, Push notifications)
    expect(plugin.subscribeToTopic).not.toHaveBeenCalled()
  })

  it("names an Android phone as such", async () => {
    env.platform = "android"
    await enableAppPush("user_1")
    expect(fetchMock).toHaveBeenCalledWith(BASE, {
      method: "POST",
      body: expect.objectContaining({
        platform: "android",
        label: "Android · Uygulama",
      }) as unknown,
    })
  })

  it("says the build has no Firebase files instead of failing (iOS and Android)", async () => {
    plugin.getToken.mockRejectedValueOnce(
      Object.assign(new Error("Firebase is not configured"), { code: "UNAVAILABLE" })
    )
    await expect(enableAppPush("user_1")).rejects.toEqual(new AppPushError("unconfigured"))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      isUnconfigured(new Error("Default FirebaseApp is not initialized in this process"))
    ).toBe(true)
    expect(isUnconfigured(new Error("SERVICE_NOT_AVAILABLE"))).toBe(false)
  })

  it("tries the token again while Apple's own one is on its way", async () => {
    vi.useFakeTimers()
    try {
      plugin.getToken
        .mockRejectedValueOnce(new Error("No APNS token specified before fetching FCM Token"))
        .mockResolvedValueOnce({ token: TOKEN })
      const done = enableAppPush("user_1")
      await vi.runAllTimersAsync()
      await done
      expect(plugin.getToken).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("undoes the registration when the phone cannot keep whose device it is", async () => {
    const { Preferences } = await import("@capacitor/preferences")
    const set = vi.spyOn(Preferences, "set").mockRejectedValueOnce(new Error("disk full"))
    await expect(enableAppPush("user_1")).rejects.toEqual(new AppPushError("no-storage"))
    set.mockRestore()
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_1`, { method: "DELETE" })
    expect(plugin.deleteToken).toHaveBeenCalled()
  })

  it("renews this phone as the app opens, removing the old token's record", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_old", token: TOKEN })
    plugin.getToken.mockResolvedValue({ token: NEW_TOKEN })
    answer("spd_new")
    await expect(renewAppDevice("user_1")).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(BASE, expect.objectContaining({ method: "POST" }))
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_old`, { method: "DELETE" })
    await expect(readAppDevice()).resolves.toEqual({
      user_id: "user_1",
      device_id: "spd_new",
      token: NEW_TOKEN,
    })
  })

  it("renews nothing this member never turned on here", async () => {
    await expect(renewAppDevice("user_1")).resolves.toBe(false)
    expect(plugin.getToken).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("drops another member's record and token, never taking it over", async () => {
    await writeAppDevice({ user_id: "user_2", device_id: "spd_2", token: TOKEN })
    await expect(renewAppDevice("user_1")).resolves.toBe(false)
    expect(plugin.deleteToken).toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(readAppDevice()).resolves.toBeNull()
  })

  it("renews nothing while the permission is off", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    plugin.checkPermissions.mockResolvedValue({ receive: "denied" })
    await expect(renewAppDevice("user_1")).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("saves a refreshed token once, only for the member whose phone is on", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    await expect(refreshAppToken("user_1", TOKEN)).resolves.toBe(false)
    await expect(refreshAppToken("user_2", NEW_TOKEN)).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()

    answer("spd_2")
    await expect(refreshAppToken("user_1", NEW_TOKEN)).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(BASE, {
      method: "POST",
      body: expect.objectContaining({ kind: "fcm", token: NEW_TOKEN }) as unknown,
    })
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_1`, { method: "DELETE" })
  })

  it("forgets this phone as the member signs out: record removed, token dropped", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    await forgetAppDevice()
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_1`, { method: "DELETE" })
    expect(plugin.deleteToken).toHaveBeenCalled()
    await expect(readAppDevice()).resolves.toBeNull()
  })

  it("clears the member's shown notifications as they sign out", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    await forgetAppDevice()
    expect(plugin.removeAllDeliveredNotifications).toHaveBeenCalled()
  })

  // Security review O1 (PR #750): only a dropped token stops the pushes
  it("keeps the record, marked, when the token could not be dropped", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    fetchMock.mockRejectedValue(new Error("offline"))
    plugin.deleteToken.mockRejectedValue(new Error("offline"))
    await expect(forgetThisDevice()).resolves.toBeUndefined()
    await expect(readAppDevice()).resolves.toEqual({
      user_id: "user_1",
      device_id: "spd_1",
      token: TOKEN,
      forgotten: true,
    })
  })

  it("drops the left token at the next member's opening, clearing the record then", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN, forgotten: true })
    await expect(renewAppDevice("user_2")).resolves.toBe(false)
    expect(plugin.deleteToken).toHaveBeenCalledTimes(1)
    expect(plugin.removeAllDeliveredNotifications).toHaveBeenCalled()
    expect(plugin.getToken).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(readAppDevice()).resolves.toBeNull()
  })

  it("keeps another member's record while their token still cannot be dropped", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    plugin.deleteToken.mockRejectedValueOnce(new Error("offline"))
    await expect(renewAppDevice("user_2")).resolves.toBe(false)
    await expect(readAppDevice()).resolves.toMatchObject({ user_id: "user_1", forgotten: true })

    // The next opening tries again
    await expect(renewAppDevice("user_2")).resolves.toBe(false)
    expect(plugin.deleteToken).toHaveBeenCalledTimes(2)
    await expect(readAppDevice()).resolves.toBeNull()
  })

  it("never turns push back on for a member who signed out of it", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN, forgotten: true })
    await expect(refreshAppToken("user_1", NEW_TOKEN)).resolves.toBe(false)
    await expect(renewAppDevice("user_1")).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(plugin.deleteToken).toHaveBeenCalledTimes(1)
    await expect(readAppDevice()).resolves.toBeNull()
  })

  it("signing out in the app removes this phone alongside the browser's record", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_app", token: TOKEN })
    await forgetThisDevice()
    expect(fetchMock).toHaveBeenCalledWith(`${BASE}/spd_app`, { method: "DELETE" })
    expect(plugin.deleteToken).toHaveBeenCalled()
  })

  it("leaves the app's record alone on the web panel", async () => {
    env.native = false
    await writeAppDevice({ user_id: "user_1", device_id: "spd_app", token: TOKEN })
    await forgetThisDevice()
    expect(fetchMock).not.toHaveBeenCalledWith(`${BASE}/spd_app`, { method: "DELETE" })
    expect(plugin.deleteToken).not.toHaveBeenCalled()
  })
})
