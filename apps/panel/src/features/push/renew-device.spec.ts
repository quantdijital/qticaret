import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renewThisDevice } from "./renew-device"
import { readThisDevice, writeThisDevice } from "./this-device"

const fetchMock = vi.hoisted(() => vi.fn())
vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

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

describe("renewThisDevice (adr/0094 §4)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ device: { id: "spd_2" } })
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, "serviceWorker")
  })

  it("saves a granted subscription again, as the browser gives it, and keeps its id", async () => {
    stubBrowser("granted", true)
    writeThisDevice({ user_id: "user_1", device_id: "spd_1", endpoint: ENDPOINT })
    await expect(renewThisDevice("user_1")).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledWith("/admin/staff/me/push-devices", {
      method: "POST",
      body: {
        subscription: { endpoint: ENDPOINT, expirationTime: null, keys: KEYS },
        label: expect.any(String) as string,
      },
    })
    expect(readThisDevice()).toEqual({ user_id: "user_1", device_id: "spd_2", endpoint: ENDPOINT })
  })

  // Security review (PR #734): no record says whose it is, so it is no one's to take
  it("drops a subscription with no record instead of saving it for whoever is signed in", async () => {
    const { unsubscribe } = stubBrowser("granted", true)
    await expect(renewThisDevice("user_1")).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(unsubscribe).toHaveBeenCalled()
    expect(readThisDevice()).toBeNull()
  })

  it("asks nothing without a permission or a subscription", async () => {
    stubBrowser("default", true)
    await expect(renewThisDevice("user_1")).resolves.toBe(false)
    stubBrowser("granted", false)
    await expect(renewThisDevice("user_1")).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("drops another member's subscription instead of taking it over", async () => {
    const { unsubscribe } = stubBrowser("granted", true)
    writeThisDevice({ user_id: "user_other", device_id: "spd_9", endpoint: ENDPOINT })
    await expect(renewThisDevice("user_1")).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(unsubscribe).toHaveBeenCalled()
    expect(readThisDevice()).toBeNull()
  })
})
