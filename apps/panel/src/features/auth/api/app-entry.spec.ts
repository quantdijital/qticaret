import { afterEach, describe, expect, it, vi } from "vitest"
import { ENTRY_SIGN_IN_FAILED, appEntrySignIn, entryBase } from "./app-entry"

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

const HANDOFF = `qth1.${"a".repeat(43)}`

describe("app entry gate", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("takes only an https gate address", () => {
    expect(entryBase("https://cp.example/x")).toBe("https://cp.example")
    expect(entryBase("ftp://cp.example")).toBeNull()
    expect(entryBase(" ")).toBeNull()
  })

  it("signs in once and reads the shops the password opened", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "https://cp.example")
    const fetch = vi.fn(() =>
      json(200, {
        shops: [
          {
            code: "demo",
            name: "Demo",
            panel_url: "https://demo.example",
            handoff: HANDOFF,
            mfa_required: true,
          },
        ],
      })
    )
    const shops = await appEntrySignIn("a@b.example", "secret", fetch)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://cp.example/public/app-entry/sign-in")
    expect(init.method).toBe("POST")
    expect(init.credentials).toBe("omit")
    expect(new Headers(init.headers).get("content-type")).toBe("application/json")
    expect(JSON.parse(init.body as string)).toEqual({ email: "a@b.example", password: "secret" })
    expect(shops).toEqual([
      {
        code: "demo",
        name: "Demo",
        panel_url: "https://demo.example",
        handoff: HANDOFF,
        mfa_required: true,
      },
    ])
  })

  it("drops a shop without a handoff or with an address the app refuses", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "https://cp.example")
    const good = { code: "ok", name: "Ok", panel_url: "https://ok.example", handoff: HANDOFF }
    const fetch = vi.fn(() =>
      json(200, {
        shops: [
          { ...good, code: "nohandoff", handoff: undefined },
          { ...good, code: "plain", panel_url: "http://plain.example" },
          { ...good, code: "" },
          null,
          good,
        ],
      })
    )
    await expect(appEntrySignIn("a@b.example", "secret", fetch)).resolves.toEqual([
      { ...good, mfa_required: false },
    ])
  })

  it("fails any wrong sign-in with the control plane's one key", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "https://cp.example")
    const fetch = vi.fn(() => json(401, { type: "unauthorized", message: ENTRY_SIGN_IN_FAILED }))
    await expect(appEntrySignIn("a@b.example", "wrong", fetch)).rejects.toMatchObject({
      status: 401,
      code: ENTRY_SIGN_IN_FAILED,
    })
  })

  it("does the gate's proof of work and sends the same sign-in again with it", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "https://cp.example")
    const challenge = {
      token: "app_entry.salt.04.1.sig",
      salt: "salt",
      bits: 4,
      expires_at: "2026-12-11T00:00:00.000Z",
    }
    const fetch = vi
      .fn()
      .mockReturnValueOnce(json(428, { message: "fraud.challenge_required", challenge }))
      .mockReturnValueOnce(json(200, { shops: [] }))

    await expect(appEntrySignIn("a@b.example", "secret", fetch)).resolves.toEqual([])

    const calls = fetch.mock.calls as unknown as [string, RequestInit][]
    expect(calls).toHaveLength(2)
    expect(new Headers(calls[0]?.[1].headers).get("x-challenge")).toBeNull()
    expect(new Headers(calls[1]?.[1].headers).get("x-challenge")).toMatch(
      /^app_entry\.salt\.04\.1\.sig\.\d+$/
    )
    expect(calls[1]?.[1].body).toBe(calls[0]?.[1].body)
  })

  it("gives up when the gate keeps asking a proof", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "https://cp.example")
    const challenge = { token: "t", salt: "s", bits: 1, expires_at: "" }
    const fetch = vi.fn(() => json(428, { message: "fraud.challenge_required", challenge }))

    await expect(appEntrySignIn("a@b.example", "secret", fetch)).rejects.toMatchObject({
      status: 428,
    })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it("says so when the build has no gate address", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "")
    await expect(appEntrySignIn("a@b.example", "x", vi.fn())).rejects.toMatchObject({
      code: "app.entry_unconfigured",
    })
  })
})
