import { describe, expect, it, vi } from "vitest"
import { memorySecretStore } from "./secure-storage"
import { REFRESH_AHEAD_MS, createTokenStore } from "./tokens"
import type { AppSession } from "./tokens"

const SHOP = "https://demo.example"
const KEY = "qticaret.app.session.demo"
const NOW = 1_800_000_000_000

const pair = (n: number) => ({
  access_token: `acc-${String(n)}`,
  refresh_token: `qta1.s.${String(n)}`,
  expires_in: 900,
  session_id: "s",
})
const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

async function setup(session: AppSession | null, fetch = vi.fn(), origin: string | null = SHOP) {
  const store = memorySecretStore()
  if (session) {
    await store.set(KEY, JSON.stringify(session))
  }
  let now = NOW
  const tokens = createTokenStore({
    store,
    origin: () => origin,
    key: () => KEY,
    fetch,
    now: () => now,
  })
  return {
    tokens,
    store,
    fetch,
    advance: (ms: number) => {
      now += ms
    },
  }
}

const live = (overrides: Partial<AppSession> = {}): AppSession => ({
  access_token: "acc-0",
  refresh_token: "qta1.s.0",
  expires_at: NOW + 15 * 60_000,
  session_id: "s",
  origin: SHOP,
  ...overrides,
})

describe("app tokens", () => {
  it("hands out the stored access token while it has time left", async () => {
    const { tokens, fetch } = await setup(live())
    await expect(tokens.accessToken()).resolves.toBe("acc-0")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("refreshes ahead of the end and keeps the rotated pair in the secure store", async () => {
    const fetch = vi.fn(() => json(200, pair(1)))
    const { tokens, store } = await setup(live({ expires_at: NOW + REFRESH_AHEAD_MS - 1 }), fetch)
    await expect(tokens.accessToken()).resolves.toBe("acc-1")
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${SHOP}/auth/app-refresh`)
    expect(JSON.parse(init.body as string)).toEqual({ refresh_token: "qta1.s.0" })
    expect(init.credentials).toBe("omit")
    const kept = JSON.parse((await store.get(KEY)) ?? "{}") as AppSession
    expect(kept).toMatchObject({ access_token: "acc-1", refresh_token: "qta1.s.1", origin: SHOP })
    expect(kept.expires_at).toBe(NOW + 900_000)
  })

  it("refreshes once however many requests meet the expired token (single flight)", async () => {
    let answer: (value: Response) => void = () => undefined
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve
        })
    )
    const { tokens } = await setup(live({ expires_at: NOW }), fetch)
    const all = Promise.all([
      tokens.accessToken(),
      tokens.accessToken(),
      tokens.afterRejected("acc-0"),
    ])
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1)
    })
    answer(new Response(JSON.stringify(pair(1)), { status: 200 }))
    await expect(all).resolves.toEqual(["acc-1", "acc-1", true])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("does not refresh again after a 401 when another request already rotated", async () => {
    const fetch = vi.fn(() => json(200, pair(2)))
    const { tokens } = await setup(live({ access_token: "acc-1" }), fetch)
    await expect(tokens.afterRejected("acc-0")).resolves.toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("forgets the session when the server ends it (reuse, logout elsewhere)", async () => {
    const fetch = vi.fn(() => json(401, { message: "staff_app.session_ended" }))
    const { tokens, store } = await setup(live(), fetch)
    await expect(tokens.afterRejected("acc-0")).resolves.toBe(false)
    await expect(store.get(KEY)).resolves.toBeNull()
    await expect(tokens.accessToken()).resolves.toBeNull()
  })

  it("keeps the session when the refresh gets no answer", async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError("offline")))
    const { tokens, store } = await setup(live(), fetch)
    await expect(tokens.afterRejected("acc-0")).resolves.toBe(false)
    await expect(store.get(KEY)).resolves.not.toBeNull()
  })

  it("trades Medusa's sign-in token for the app's session", async () => {
    const fetch = vi.fn(() => json(200, pair(1)))
    const { tokens } = await setup(null, fetch)
    await tokens.open("medusa-jwt", "Safari 18 · iOS")
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${SHOP}/auth/app-session`)
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer medusa-jwt")
    expect(JSON.parse(init.body as string)).toEqual({ device_label: "Safari 18 · iOS" })
    await expect(tokens.accessToken()).resolves.toBe("acc-1")
  })

  it("keeps the origin that issued the session with it", async () => {
    const fetch = vi.fn(() => json(200, pair(1)))
    const { tokens, store } = await setup(null, fetch)
    await tokens.open("medusa-jwt", null)
    const kept = JSON.parse((await store.get(KEY)) ?? "{}") as AppSession
    expect(kept.origin).toBe(SHOP)
  })

  it.each([
    ["another origin", live({ origin: "https://evil.example" })],
    ["none (saved before sessions named theirs)", { ...live(), origin: undefined }],
  ])("never sends a session issued by %s to this shop", async (_name, session) => {
    const fetch = vi.fn(() => json(200, pair(1)))
    const { tokens } = await setup(
      live({ ...(session as AppSession), expires_at: NOW + REFRESH_AHEAD_MS - 1 }),
      fetch
    )
    await expect(tokens.accessToken()).resolves.toBeNull()
    await expect(tokens.afterRejected("acc-0")).resolves.toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("sends the refresh and the sign-out to the session's own origin, not the one read later", async () => {
    // The shop's origin reads differently once the session is in hand: the
    // refresh token and the access token still only go back to their issuer
    const fetch = vi.fn(() => json(200, pair(1)))
    const store = memorySecretStore()
    await store.set(KEY, JSON.stringify(live({ expires_at: NOW + REFRESH_AHEAD_MS - 1 })))
    let reads = 0
    const tokens = createTokenStore({
      store,
      origin: () => (++reads <= 2 ? SHOP : "https://evil.example"),
      key: () => KEY,
      fetch,
      now: () => NOW,
    })
    // Reads 1-2 (load, the refresh's load) see the shop; the request comes after
    await tokens.accessToken()
    reads = 0
    await tokens.end()
    const urls = (fetch.mock.calls as unknown as [string][]).map(([url]) => url)
    expect(urls).toEqual([`${SHOP}/auth/app-refresh`, `${SHOP}/auth/app-session`])
  })

  it("gives nothing when no shop origin is known", async () => {
    const fetch = vi.fn(() => json(200, pair(1)))
    const { tokens } = await setup(live(), fetch, null)
    await expect(tokens.accessToken()).resolves.toBeNull()
    await expect(tokens.open("medusa-jwt", null)).rejects.toMatchObject({ status: 0 })
    expect(fetch).not.toHaveBeenCalled()
  })

  it("fails the trade with the server's key", async () => {
    const fetch = vi.fn(() => json(401, { message: "Unauthorized", code: "auth.stale" }))
    const { tokens } = await setup(null, fetch)
    await expect(tokens.open("old", null)).rejects.toMatchObject({
      status: 401,
      code: "auth.stale",
    })
  })

  it("signs out: the server ends the session and the device forgets it, even offline", async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError("offline")))
    const { tokens, store } = await setup(live(), fetch)
    await tokens.end()
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${SHOP}/auth/app-session`)
    expect(init.method).toBe("DELETE")
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer acc-0")
    await expect(store.get(KEY)).resolves.toBeNull()
  })
})
