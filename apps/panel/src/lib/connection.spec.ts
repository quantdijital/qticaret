import { afterEach, describe, expect, it, vi } from "vitest"
import { createConnection, BUILD_TARGET, apiFetch, apiOrigin, apiUrl } from "./connection"
import type { TokenStore } from "./app/tokens"

const SHOP = "https://demo.example"
const ok = (body: unknown = {}, init: ResponseInit = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, ...init }))
const status = (code: number) => Promise.resolve(new Response("{}", { status: code }))

function spies(initial: string | null, next: string | null = null) {
  let current = initial
  const accessToken = vi.fn(() => Promise.resolve(current))
  const afterRejected = vi.fn((used: string) => {
    current = used === current ? next : current
    return Promise.resolve(current !== null)
  })
  return {
    store: { accessToken, afterRejected } as unknown as TokenStore,
    accessToken,
    afterRejected,
  }
}
const tokens = (initial: string | null, next: string | null = null) => spies(initial, next).store

const sent = (fetch: ReturnType<typeof vi.fn>, call = 0) => {
  const [input, init] = fetch.mock.calls[call] as [URL | string, RequestInit]
  return { url: String(input), init, auth: new Headers(init.headers).get("authorization") }
}

describe("web build (the module's default)", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("is the web target unless built with --mode app", () => {
    expect(BUILD_TARGET).toBe("web")
  })

  it("hands the request to fetch exactly as the call site gave it", async () => {
    const fetch = vi.fn(() => ok())
    vi.stubGlobal("fetch", fetch)
    const init = { method: "POST", credentials: "same-origin" as const, body: "{}" }
    await apiFetch("/admin/orders/o_1/cancel", init)
    expect(fetch).toHaveBeenCalledWith("/admin/orders/o_1/cancel", init)
  })

  it("resolves addresses against the page's own origin", () => {
    expect(apiOrigin()).toBe(window.location.origin)
    expect(apiUrl("/auth/user/emailpass").href).toBe(
      new URL("/auth/user/emailpass", window.location.origin).href
    )
  })

  it("sends the browser to a download, the cookie along", async () => {
    const navigate = vi.fn()
    await createConnection({ target: "web", navigate }).download("/admin/async-jobs/j_1/result")
    expect(navigate).toHaveBeenCalledWith(
      new URL("/admin/async-jobs/j_1/result", window.location.origin).href
    )
  })
})

describe("app build", () => {
  it("sends to the chosen shop with the bearer and no cookies", async () => {
    const fetch = vi.fn(() => ok())
    const app = createConnection({
      target: "app",
      shopOrigin: () => SHOP,
      tokens: tokens("acc-1"),
      fetch,
    })
    await app.fetch("/admin/users/me", { credentials: "include" })
    const { url, init, auth } = sent(fetch)
    expect(url).toBe(`${SHOP}/admin/users/me`)
    expect(init.credentials).toBe("omit")
    expect(auth).toBe("Bearer acc-1")
  })

  it("never sends the bearer to another origin", async () => {
    const fetch = vi.fn(() => ok())
    const app = createConnection({
      target: "app",
      shopOrigin: () => SHOP,
      tokens: tokens("acc-1"),
      fetch,
    })
    await app.fetch(new URL("https://files.example/x.csv"))
    expect(sent(fetch).auth).toBeNull()
  })

  it("keeps an authorization the caller set (the sign-in's own token)", async () => {
    const fetch = vi.fn(() => ok())
    const store = spies("acc-1")
    const app = createConnection({
      target: "app",
      shopOrigin: () => SHOP,
      tokens: store.store,
      fetch,
    })
    await app.fetch("/auth/mfa/challenges/c/verify", {
      method: "POST",
      headers: { authorization: "Bearer medusa" },
    })
    expect(sent(fetch).auth).toBe("Bearer medusa")
    expect(store.accessToken).not.toHaveBeenCalled()
  })

  it("tries once more with the refreshed token after a 401", async () => {
    const fetch = vi
      .fn()
      .mockReturnValueOnce(status(401))
      .mockReturnValueOnce(ok({ a: 1 }))
    const store = spies("old", "new")
    const app = createConnection({
      target: "app",
      shopOrigin: () => SHOP,
      tokens: store.store,
      fetch,
    })
    const response = await app.fetch("/admin/orders", { method: "POST", body: "{}" })
    expect(response.status).toBe(200)
    expect(store.afterRejected).toHaveBeenCalledWith("old")
    expect(sent(fetch, 1).auth).toBe("Bearer new")
  })

  it("hands the 401 back when no refresh is to be had", async () => {
    const fetch = vi.fn(() => status(401))
    const app = createConnection({
      target: "app",
      shopOrigin: () => SHOP,
      tokens: tokens("old", null),
      fetch,
    })
    expect((await app.fetch("/admin/orders")).status).toBe(401)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("answers 401 without a request before a shop is chosen", async () => {
    const fetch = vi.fn(() => ok())
    const app = createConnection({ target: "app", shopOrigin: () => null, tokens: null, fetch })
    expect((await app.fetch("/admin/users/me")).status).toBe(401)
    expect(fetch).not.toHaveBeenCalled()
    expect(app.origin()).toBe("")
  })

  it("fetches a shop's file with the bearer and saves it", async () => {
    const fetch = vi.fn(() =>
      ok("a;b", { headers: { "content-disposition": 'attachment; filename="orders.csv"' } })
    )
    const saveBlob = vi.fn()
    const app = createConnection({
      target: "app",
      shopOrigin: () => SHOP,
      tokens: tokens("acc-1"),
      fetch,
      saveBlob,
    })
    await app.download("/admin/async-jobs/j_1/result")
    expect(sent(fetch).auth).toBe("Bearer acc-1")
    expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), "orders.csv")
  })

  it("opens a link elsewhere only over https, without the bearer", async () => {
    const fetch = vi.fn()
    const navigate = vi.fn()
    const app = createConnection({
      target: "app",
      shopOrigin: () => SHOP,
      tokens: tokens("acc-1"),
      fetch,
      navigate,
      allowLocalHttp: false,
    })
    await app.download("https://files.example/export.csv?sig=1")
    expect(navigate).toHaveBeenCalledWith("https://files.example/export.csv?sig=1")
    for (const href of [
      "http://files.example/export.csv",
      "http://localhost:9000/export.csv",
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/hosts",
    ]) {
      await expect(app.download(href)).rejects.toThrow("download refused")
    }
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("lets a download go to http on this machine only while developing", async () => {
    const navigate = vi.fn()
    const app = createConnection({
      target: "app",
      shopOrigin: () => SHOP,
      tokens: tokens("acc-1"),
      navigate,
      allowLocalHttp: true,
    })
    await app.download("http://localhost:9000/export.csv")
    expect(navigate).toHaveBeenCalledWith("http://localhost:9000/export.csv")
    await expect(app.download("http://files.example/export.csv")).rejects.toThrow()
  })

  it("gives the bearer for a request it does not send", async () => {
    const app = createConnection({ target: "app", shopOrigin: () => SHOP, tokens: tokens("t") })
    await expect(app.authHeaders(`${SHOP}/admin/products/p/videos`)).resolves.toEqual({
      authorization: "Bearer t",
    })
    await expect(app.authHeaders(new URL("/admin/x", SHOP))).resolves.toEqual({
      authorization: "Bearer t",
    })
    await expect(app.authHeaders("/admin/x")).resolves.toEqual({ authorization: "Bearer t" })
    const web = createConnection({ target: "web" })
    await expect(web.authHeaders("/admin/x")).resolves.toEqual({})
  })

  it("gives no bearer for a request to any other origin", async () => {
    const app = createConnection({ target: "app", shopOrigin: () => SHOP, tokens: tokens("t") })
    await expect(app.authHeaders("https://evil.example/admin/x")).resolves.toEqual({})
    await expect(app.authHeaders(new URL("https://files.example/upload"))).resolves.toEqual({})
    await expect(app.authHeaders("//evil.example/x")).resolves.toEqual({})
    const none = createConnection({ target: "app", shopOrigin: () => null, tokens: tokens("t") })
    await expect(none.authHeaders("/admin/x")).resolves.toEqual({})
  })
})
