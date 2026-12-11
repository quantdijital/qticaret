import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { forgetThisDevice } from "./forget-device"
import { renewThisDevice } from "./renew-device"
import { readThisDevice, writeThisDevice } from "./this-device"
import type * as ApiModule from "@/lib/api"

const apiMock = vi.hoisted(() => vi.fn())
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof ApiModule>()),
  api: apiMock,
}))

const BASE = "/admin/cp/me/push-devices"
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc"
const KEYS = { p256dh: "B".repeat(87), auth: "A".repeat(22) }

function stubBrowser(permission: NotificationPermission, subscribed: boolean) {
  const unsubscribe = vi.fn(() => Promise.resolve(true))
  const subscription = subscribed
    ? {
        endpoint: ENDPOINT,
        toJSON: () => ({ endpoint: ENDPOINT, expirationTime: null, keys: KEYS }),
        unsubscribe,
      }
    : null
  vi.stubGlobal("Notification", { permission })
  vi.stubGlobal("PushManager", Object)
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: () =>
        Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve(subscription) } }),
    },
  })
  return { unsubscribe }
}

describe("renewThisDevice (adr/0094 Ek 2026-12-11)", () => {
  beforeEach(() => {
    apiMock.mockReset()
    apiMock.mockResolvedValue({ device: { id: "cppdev_2" } })
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, "serviceWorker")
  })

  it("saves the member's own subscription again, as the browser gives it, and keeps its id", async () => {
    stubBrowser("granted", true)
    writeThisDevice({ user_id: "user_1", device_id: "cppdev_1", endpoint: ENDPOINT })
    await expect(renewThisDevice("user_1")).resolves.toBe(true)
    expect(apiMock).toHaveBeenCalledWith(BASE, {
      method: "POST",
      body: {
        subscription: { endpoint: ENDPOINT, expirationTime: null, keys: KEYS },
        label: expect.any(String) as string,
      },
    })
    expect(readThisDevice()).toEqual({
      user_id: "user_1",
      device_id: "cppdev_2",
      endpoint: ENDPOINT,
    })
  })

  // The shop panel's security review (PR #734): no record says whose it is
  it("drops a subscription with no record instead of saving it for whoever is signed in", async () => {
    const { unsubscribe } = stubBrowser("granted", true)
    await expect(renewThisDevice("user_1")).resolves.toBe(false)
    expect(apiMock).not.toHaveBeenCalled()
    expect(unsubscribe).toHaveBeenCalled()
    expect(readThisDevice()).toBeNull()
  })

  it("drops another member's subscription instead of taking it over", async () => {
    const { unsubscribe } = stubBrowser("granted", true)
    writeThisDevice({ user_id: "user_other", device_id: "cppdev_9", endpoint: ENDPOINT })
    await expect(renewThisDevice("user_1")).resolves.toBe(false)
    expect(apiMock).not.toHaveBeenCalled()
    expect(unsubscribe).toHaveBeenCalled()
    expect(readThisDevice()).toBeNull()
  })

  it("asks nothing without a permission or a subscription", async () => {
    stubBrowser("default", true)
    await expect(renewThisDevice("user_1")).resolves.toBe(false)
    stubBrowser("granted", false)
    await expect(renewThisDevice("user_1")).resolves.toBe(false)
    expect(apiMock).not.toHaveBeenCalled()
  })

  it("keeps the record when the control plane refuses (push off): the caller swallows it", async () => {
    stubBrowser("granted", true)
    writeThisDevice({ user_id: "user_1", device_id: "cppdev_1", endpoint: ENDPOINT })
    apiMock.mockRejectedValue(new Error("cp.push_disabled"))
    await expect(renewThisDevice("user_1")).rejects.toThrow("cp.push_disabled")
    expect(readThisDevice()?.device_id).toBe("cppdev_1")
  })
})

describe("forgetThisDevice (signing out)", () => {
  beforeEach(() => {
    apiMock.mockReset()
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, "serviceWorker")
  })

  it("removes this device on the server, drops the subscription and the record", async () => {
    apiMock.mockResolvedValue({ id: "cppdev_1", deleted: true })
    const { unsubscribe } = stubBrowser("granted", true)
    writeThisDevice({ user_id: "user_1", device_id: "cppdev_1", endpoint: ENDPOINT })
    await forgetThisDevice()
    expect(apiMock).toHaveBeenCalledWith(`${BASE}/cppdev_1`, { method: "DELETE" })
    expect(unsubscribe).toHaveBeenCalled()
    expect(readThisDevice()).toBeNull()
  })

  it("still drops the subscription when the server is away", async () => {
    apiMock.mockRejectedValue(new Error("offline"))
    const { unsubscribe } = stubBrowser("granted", true)
    writeThisDevice({ user_id: "user_1", device_id: "cppdev_1", endpoint: ENDPOINT })
    await forgetThisDevice()
    expect(unsubscribe).toHaveBeenCalled()
    expect(readThisDevice()).toBeNull()
  })

  it("never holds up signing out past its wait", async () => {
    apiMock.mockReturnValue(new Promise(() => undefined))
    stubBrowser("granted", true)
    writeThisDevice({ user_id: "user_1", device_id: "cppdev_1", endpoint: ENDPOINT })
    await expect(forgetThisDevice(10)).resolves.toBeUndefined()
  })
})
