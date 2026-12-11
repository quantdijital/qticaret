import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * The panel's service worker (public/sw.js), run against a stand-in of
 * its global scope: what a push shows, where a tap leads, and that it
 * never caches (no fetch handler).
 */

// Tests run from the package
const SOURCE = readFileSync(join(process.cwd(), "public/sw.js"), "utf8")
const ORIGIN = "https://magaza.example.com"

type Listener = (event: Record<string, unknown>) => void

interface Window {
  focus: ReturnType<typeof vi.fn>
  postMessage: ReturnType<typeof vi.fn>
}

function loadWorker(open: Window[] = []) {
  const listeners = new Map<string, Listener>()
  const showNotification = vi.fn(() => Promise.resolve())
  const openWindow = vi.fn(() => Promise.resolve(null))
  const scope = {
    location: { origin: ORIGIN },
    navigator: { userAgent: "test" },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn(),
    registration: { showNotification, pushManager: {} },
    clients: { matchAll: vi.fn(() => Promise.resolve(open)), openWindow, claim: vi.fn() },
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the file under test, as a worker runs it
  const run = new Function("self", "fetch", SOURCE) as (self: unknown, fetch: unknown) => void
  run(scope, vi.fn())
  /** Dispatches an event; resolves once the worker's waitUntil work is done. */
  const fire = async (type: string, event: Record<string, unknown>) => {
    let work: Promise<unknown> = Promise.resolve()
    listeners.get(type)?.({
      ...event,
      waitUntil: (promise: Promise<unknown>) => {
        work = promise
      },
    })
    await work
  }
  return { listeners, fire, showNotification, openWindow }
}

const pushOf = (data: unknown) => ({ data: { json: () => data } })
const windowStub = (): Window => ({
  focus: vi.fn(() => Promise.resolve()),
  postMessage: vi.fn(),
})

describe("the panel's service worker (adr/0094 §2)", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("handles push and taps only: no fetch handler, nothing cached", () => {
    const { listeners } = loadWorker()
    expect(listeners.has("fetch")).toBe(false)
    expect([...listeners.keys()]).toEqual(
      expect.arrayContaining(["push", "notificationclick", "pushsubscriptionchange"])
    )
    expect(SOURCE).not.toMatch(/caches\./)
  })

  it("shows the server's push with the panel's icons and tells open panels", async () => {
    const open = windowStub()
    const { fire, showNotification } = loadWorker([open])
    await fire(
      "push",
      pushOf({ title: "Yeni sipariş #1042", body: "1.250 ₺", url: "/orders/order_1", tag: "t:1" })
    )
    expect(showNotification).toHaveBeenCalledWith("Yeni sipariş #1042", {
      body: "1.250 ₺",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: "t:1",
      data: { url: "/orders/order_1" },
    })
    expect(open.postMessage).toHaveBeenCalledWith({ type: "qt-push:alert" })
  })

  it("never leads to another site, and words an unreadable push plainly", async () => {
    const { fire, showNotification } = loadWorker()
    await fire("push", pushOf({ title: "x", url: "https://evil.example/phish" }))
    await fire("push", pushOf({ title: "y", url: "//evil.example/x" }))
    await fire("push", {
      data: {
        json: () => {
          throw new Error("not json")
        },
      },
    })
    const calls = showNotification.mock.calls as unknown as [string, { data: { url: string } }][]
    expect(calls.map(([, options]) => options.data.url)).toEqual([
      "/notifications",
      "/notifications",
      "/notifications",
    ])
    expect(calls[2]?.[0]).toBe("Yeni bildirim")
  })

  it("brings an open panel forward on a tap and has it move to the page", async () => {
    const open = windowStub()
    const { fire, openWindow } = loadWorker([open])
    const close = vi.fn()
    await fire("notificationclick", {
      notification: { close, data: { url: "/orders/returns?view=requested" } },
    })
    expect(close).toHaveBeenCalled()
    expect(open.focus).toHaveBeenCalled()
    expect(open.postMessage).toHaveBeenCalledWith({
      type: "qt-push:open",
      url: "/orders/returns?view=requested",
    })
    expect(openWindow).not.toHaveBeenCalled()
  })

  it("opens the panel at the page when none is open", async () => {
    const { fire, openWindow } = loadWorker([])
    await fire("notificationclick", {
      notification: { close: vi.fn(), data: { url: "https://evil.example/" } },
    })
    expect(openWindow).toHaveBeenCalledWith("/notifications")
  })
})
