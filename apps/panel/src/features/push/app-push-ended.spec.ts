import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { readAppDevice, writeAppDevice } from "./app-device"
import { forgetEndedAppSession, renewAppDevice, settleForgottenRecord } from "./app-push"

const fetchMock = vi.hoisted(() => vi.fn())
const store = vi.hoisted(() => new Map<string, string>())
const plugin = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  getToken: vi.fn(),
  deleteToken: vi.fn(),
  removeAllDeliveredNotifications: vi.fn(),
}))
const local = vi.hoisted(() => ({ removeAllDeliveredNotifications: vi.fn() }))

vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: local }))
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("@/features/native/platform", () => ({
  isNativeApp: () => true,
  nativePlatform: () => "android",
}))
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

const TOKEN = `${"a".repeat(40)}:APA91b${"B".repeat(100)}`

// Security review D2 (PR #750): a session that ran out stops this phone's pushes
describe("the app's push when the session ends without a sign-out", () => {
  beforeEach(() => {
    store.clear()
    fetchMock.mockReset()
    for (const mock of Object.values(plugin)) {
      mock.mockReset()
    }
    plugin.checkPermissions.mockResolvedValue({ receive: "granted" })
    plugin.deleteToken.mockResolvedValue(undefined)
    plugin.removeAllDeliveredNotifications.mockResolvedValue(undefined)
    local.removeAllDeliveredNotifications.mockReset().mockResolvedValue(undefined)
  })

  it("drops the token and the record, asking the server nothing (no session left)", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    await forgetEndedAppSession()
    expect(plugin.deleteToken).toHaveBeenCalledTimes(1)
    // Android: the open app's own notifications go too (security review of PR #758, B3)
    expect(local.removeAllDeliveredNotifications).toHaveBeenCalled()
    expect(plugin.removeAllDeliveredNotifications).toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(readAppDevice()).resolves.toBeNull()
  })

  it("keeps the record, marked, when the token could not be dropped", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    plugin.deleteToken.mockRejectedValue(new Error("offline"))
    await expect(forgetEndedAppSession()).resolves.toBeUndefined()
    await expect(readAppDevice()).resolves.toEqual({
      user_id: "user_1",
      device_id: "spd_1",
      token: TOKEN,
      forgotten: true,
    })
  })

  it("never turns push back on as the same member signs in again; the next opening retries the drop", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    plugin.deleteToken.mockRejectedValueOnce(new Error("offline"))
    await forgetEndedAppSession()
    await expect(renewAppDevice("user_1")).resolves.toBe(false)
    expect(plugin.deleteToken).toHaveBeenCalledTimes(2)
    expect(plugin.getToken).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(readAppDevice()).resolves.toBeNull()
  })

  it("touches nothing when this phone holds no record", async () => {
    await forgetEndedAppSession()
    expect(plugin.deleteToken).not.toHaveBeenCalled()
    expect(plugin.removeAllDeliveredNotifications).not.toHaveBeenCalled()
  })
})

// Security review of PR #758, D2: a left token is dropped again without waiting for a sign-in
describe("a marked record as the app starts or comes back", () => {
  beforeEach(() => {
    store.clear()
    for (const mock of Object.values(plugin)) {
      mock.mockReset()
    }
    plugin.deleteToken.mockResolvedValue(undefined)
  })

  it("drops its token again and clears the record once dropped", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN, forgotten: true })
    plugin.deleteToken.mockRejectedValueOnce(new Error("offline"))
    await settleForgottenRecord()
    await expect(readAppDevice()).resolves.toMatchObject({ forgotten: true })
    await settleForgottenRecord()
    expect(plugin.deleteToken).toHaveBeenCalledTimes(2)
    await expect(readAppDevice()).resolves.toBeNull()
  })

  it("leaves a member's record that push is on for alone", async () => {
    await writeAppDevice({ user_id: "user_1", device_id: "spd_1", token: TOKEN })
    await settleForgottenRecord()
    expect(plugin.deleteToken).not.toHaveBeenCalled()
    await expect(readAppDevice()).resolves.toMatchObject({ user_id: "user_1" })
  })
})
