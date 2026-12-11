import { beforeEach, describe, expect, it, vi } from "vitest"
import { listenAppPush, listenAppToken } from "./app-push-listeners"

type Listener = (event: unknown) => void

const listeners = vi.hoisted(() => new Map<string, Listener>())
const removed = vi.hoisted(() => vi.fn())
const plugin = vi.hoisted(() => ({
  addListener: vi.fn((name: string, listener: Listener) => {
    listeners.set(name, listener)
    return Promise.resolve({ remove: () => removed(name) as Promise<void> })
  }),
}))

const env = vi.hoisted(() => ({ platform: "ios" }))
const show = vi.hoisted(() => vi.fn(() => Promise.resolve()))

vi.mock("@capacitor-firebase/messaging", () => ({ FirebaseMessaging: plugin }))
// The open app's own notifications share the listener map: their event names differ
vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: plugin }))
vi.mock("@/features/native/platform", () => ({ nativePlatform: () => env.platform }))
vi.mock("./app-push-display", () => ({ showOpenAppPush: show }))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

const tap = (data: unknown, actionId = "tap") => {
  listeners.get("notificationActionPerformed")?.({ actionId, notification: { data } })
}

describe("store app notification listeners (adr/0094 §9)", () => {
  beforeEach(() => {
    env.platform = "ios"
    listeners.clear()
    removed.mockReset()
    show.mockClear()
    plugin.addListener.mockClear()
  })

  it("refreshes the bell and shows a push that comes while the app is open", async () => {
    const onAlert = vi.fn()
    const onOpen = vi.fn()
    listenAppPush({ onAlert, onOpen })
    await flush()
    const notification = { title: "Yeni sipariş", body: "#1001", data: { url: "/orders" } }
    listeners.get("notificationReceived")?.({ notification })
    expect(onAlert).toHaveBeenCalledTimes(1)
    expect(show).toHaveBeenCalledWith(notification)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it("listens to no local notification on iPhone (it shows the push itself)", async () => {
    listenAppPush({ onAlert: vi.fn(), onOpen: vi.fn() })
    await flush()
    expect(listeners.has("localNotificationActionPerformed")).toBe(false)
  })

  it("opens the page of a tapped local notification on Android, a panel path only", async () => {
    env.platform = "android"
    const onAlert = vi.fn()
    const onOpen = vi.fn()
    const stop = listenAppPush({ onAlert, onOpen })
    await flush()
    const tapLocal = (extra: unknown, actionId = "tap") => {
      listeners.get("localNotificationActionPerformed")?.({ actionId, notification: { extra } })
    }
    tapLocal({ url: "/orders/order_1" })
    tapLocal({ url: "//evil.example" })
    tapLocal({ url: "/orders" }, "dismiss")
    expect(onOpen.mock.calls).toEqual([["/orders/order_1"], ["/"]])
    expect(onAlert).toHaveBeenCalledTimes(3)
    stop()
    expect(removed).toHaveBeenCalledWith("localNotificationActionPerformed")
    expect(removed).toHaveBeenCalledWith("notificationReceived")
  })

  it("opens a tapped notification's panel path", async () => {
    const onOpen = vi.fn()
    listenAppPush({ onAlert: vi.fn(), onOpen })
    await flush()
    tap({ url: "/orders/order_1" })
    expect(onOpen).toHaveBeenCalledWith("/orders/order_1")
  })

  it.each([
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    undefined,
  ])("opens the panel's home instead of %s", async (url) => {
    const onOpen = vi.fn()
    listenAppPush({ onAlert: vi.fn(), onOpen })
    await flush()
    tap({ url })
    expect(onOpen).toHaveBeenCalledWith("/")
  })

  it("opens nothing for a dismissed notification", async () => {
    const onOpen = vi.fn()
    listenAppPush({ onAlert: vi.fn(), onOpen })
    await flush()
    tap({ url: "/orders" }, "dismiss")
    expect(onOpen).not.toHaveBeenCalled()
  })

  it("removes its listeners when stopped", async () => {
    const stop = listenAppPush({ onAlert: vi.fn(), onOpen: vi.fn() })
    await flush()
    stop()
    expect(removed).toHaveBeenCalledWith("notificationReceived")
    expect(removed).toHaveBeenCalledWith("notificationActionPerformed")
  })

  it("adds none when stopped before the plugin loaded", async () => {
    const stop = listenAppPush({ onAlert: vi.fn(), onOpen: vi.fn() })
    stop()
    await flush()
    expect(plugin.addListener).not.toHaveBeenCalled()
  })

  it("hands a new token on", async () => {
    const onToken = vi.fn()
    const stop = listenAppToken(onToken)
    await flush()
    listeners.get("tokenReceived")?.({ token: "t" })
    expect(onToken).toHaveBeenCalledWith("t")
    stop()
    expect(removed).toHaveBeenCalledWith("tokenReceived")
  })
})
