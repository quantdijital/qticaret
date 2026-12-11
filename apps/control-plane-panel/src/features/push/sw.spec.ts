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
const ORIGIN = "https://cp.example.com"

type Listener = (event: Record<string, unknown>) => void

interface Window {
  focus: ReturnType<typeof vi.fn>
  postMessage: ReturnType<typeof vi.fn>
}

function loadWorker(open: Window[] = []) {
  const listeners = new Map<string, Listener>()
  const showNotification = vi.fn(() => Promise.resolve())
  const openWindow = vi.fn(() => Promise.resolve(null))
  const fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }))
  const subscribe = vi.fn(() => Promise.resolve(subscriptionStub(NEW_ENDPOINT)))
  const scope = {
    location: { origin: ORIGIN },
    navigator: { userAgent: "test" },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn(),
    registration: { showNotification, pushManager: { subscribe } },
    clients: { matchAll: vi.fn(() => Promise.resolve(open)), openWindow, claim: vi.fn() },
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the file under test, as a worker runs it
  const run = new Function("self", "fetch", SOURCE) as (self: unknown, fetch: unknown) => void
  run(scope, fetch)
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
  return { listeners, fire, showNotification, openWindow, fetch, subscribe }
}

const OLD_ENDPOINT = "https://fcm.googleapis.com/fcm/send/old"
const NEW_ENDPOINT = "https://fcm.googleapis.com/fcm/send/new"

function subscriptionStub(endpoint: string) {
  return {
    endpoint,
    options: { applicationServerKey: new Uint8Array([4, 1, 2]).buffer },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: "p", auth: "a" } }),
  }
}

const pushOf = (data: unknown) => ({ data: { json: () => data } })
const windowStub = (): Window => ({
  focus: vi.fn(() => Promise.resolve()),
  postMessage: vi.fn(),
})

describe("the control plane panel's service worker (adr/0094 Ek 2026-12-11)", () => {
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
      pushOf({ title: "Yeni sipariş #1042", body: "1.250 ₺", url: "/tenants/tnt_1", tag: "t:1" })
    )
    expect(showNotification).toHaveBeenCalledWith("Yeni sipariş #1042", {
      body: "1.250 ₺",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: "t:1",
      data: { url: "/tenants/tnt_1" },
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
    expect(calls.map(([, options]) => options.data.url)).toEqual(["/", "/", "/"])
    expect(calls[2]?.[0]).toBe("Yeni bildirim")
  })

  it("brings an open panel forward on a tap and has it move to the page", async () => {
    const open = windowStub()
    const { fire, openWindow } = loadWorker([open])
    const close = vi.fn()
    await fire("notificationclick", {
      notification: { close, data: { url: "/support/sup_1?view=thread" } },
    })
    expect(close).toHaveBeenCalled()
    expect(open.focus).toHaveBeenCalled()
    expect(open.postMessage).toHaveBeenCalledWith({
      type: "qt-push:open",
      url: "/support/sup_1?view=thread",
    })
    expect(openWindow).not.toHaveBeenCalled()
  })

  it("opens the panel at the page when none is open", async () => {
    const { fire, openWindow } = loadWorker([])
    await fire("notificationclick", {
      notification: { close: vi.fn(), data: { url: "/tenants/tnt_1?tab=items" } },
    })
    await fire("notificationclick", {
      notification: { close: vi.fn(), data: { url: "https://evil.example/" } },
    })
    // A full address of this origin: never a bare path a browser could read as another host
    expect(openWindow.mock.calls).toEqual([[`${ORIGIN}/tenants/tnt_1?tab=items`], [`${ORIGIN}/`]])
  })

  // Security review (PR #734): a path starting "//" names another host once used alone
  it.each([
    `${ORIGIN}//evil.com`,
    `${ORIGIN}//evil.com/x?y=1`,
    "/.//evil.com",
    "/./..//evil.com",
    "//evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "/x?next=\\\\evil.com",
    "javascript:alert(1)",
  ])("never opens another site for %s", async (url) => {
    const open = windowStub()
    const shown = loadWorker([open])
    await shown.fire("push", pushOf({ title: "x", url }))
    const [[, options]] = shown.showNotification.mock.calls as unknown as [
      [string, { data: { url: string } }],
    ]
    expect(options.data.url).toBe("/")

    const closed = loadWorker([])
    await closed.fire("notificationclick", { notification: { close: vi.fn(), data: { url } } })
    expect(closed.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`)

    await shown.fire("notificationclick", { notification: { close: vi.fn(), data: { url } } })
    expect(open.postMessage).toHaveBeenCalledWith({ type: "qt-push:open", url: "/" })
  })

  it("saves a renewed subscription in the old one's place, naming the old address", async () => {
    const { fire, fetch } = loadWorker()
    await fire("pushsubscriptionchange", {
      oldSubscription: subscriptionStub(OLD_ENDPOINT),
      newSubscription: subscriptionStub(NEW_ENDPOINT),
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [path, init] = fetch.mock.calls[0] as unknown as [
      string,
      { method: string; body: string },
    ]
    expect(path).toBe("/admin/cp/me/push-devices")
    expect(init.method).toBe("POST")
    expect(JSON.parse(init.body)).toMatchObject({
      subscription: { endpoint: NEW_ENDPOINT },
      old_endpoint: OLD_ENDPOINT,
    })
  })

  it("subscribes again with the old key when the browser gave no new subscription", async () => {
    const { fire, fetch, subscribe } = loadWorker()
    await fire("pushsubscriptionchange", { oldSubscription: subscriptionStub(OLD_ENDPOINT) })
    expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
    const [, init] = fetch.mock.calls[0] as unknown as [string, { body: string }]
    expect(JSON.parse(init.body)).toMatchObject({ old_endpoint: OLD_ENDPOINT })
  })

  // The control plane takes old_endpoint null only for a subscription already the caller's
  it("names no old address when the browser gave none, and subscribes nothing itself", async () => {
    const { fire, fetch, subscribe } = loadWorker()
    await fire("pushsubscriptionchange", { newSubscription: subscriptionStub(NEW_ENDPOINT) })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [, init] = fetch.mock.calls[0] as unknown as [string, { body: string }]
    expect(JSON.parse(init.body)).toMatchObject({
      subscription: { endpoint: NEW_ENDPOINT },
      old_endpoint: null,
    })
    expect(subscribe).not.toHaveBeenCalled()
  })

  it("sends nothing with neither subscription: whoever is signed in gets no device", async () => {
    const { fire, fetch, subscribe } = loadWorker()
    await fire("pushsubscriptionchange", { oldSubscription: null })
    await fire("pushsubscriptionchange", {})
    expect(fetch).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled()
  })

  it("keeps quiet when the control plane refuses the renewal", async () => {
    const { fire, fetch } = loadWorker()
    fetch.mockImplementation(() =>
      Promise.resolve({
        ok: false,
        json: () => Promise.resolve({ message: "cp.push_renewal_refused" }),
      })
    )
    await expect(
      fire("pushsubscriptionchange", {
        oldSubscription: subscriptionStub(OLD_ENDPOINT),
        newSubscription: subscriptionStub(NEW_ENDPOINT),
      })
    ).resolves.toBeUndefined()
  })
})
