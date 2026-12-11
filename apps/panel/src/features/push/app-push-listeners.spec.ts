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

vi.mock("@capacitor-firebase/messaging", () => ({ FirebaseMessaging: plugin }))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

const tap = (data: unknown, actionId = "tap") => {
  listeners.get("notificationActionPerformed")?.({ actionId, notification: { data } })
}

describe("store app notification listeners (adr/0094 §9)", () => {
  beforeEach(() => {
    listeners.clear()
    removed.mockReset()
    plugin.addListener.mockClear()
  })

  it("refreshes the bell when a push comes while the app is open", async () => {
    const onAlert = vi.fn()
    const onOpen = vi.fn()
    listenAppPush({ onAlert, onOpen })
    await flush()
    listeners.get("notificationReceived")?.({ notification: { data: { url: "/orders" } } })
    expect(onAlert).toHaveBeenCalledTimes(1)
    expect(onOpen).not.toHaveBeenCalled()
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
