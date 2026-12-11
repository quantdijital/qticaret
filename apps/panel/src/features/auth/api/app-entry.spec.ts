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

  it("says so when the build has no gate address", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "")
    await expect(appEntrySignIn("a@b.example", "x", vi.fn())).rejects.toMatchObject({
      code: "app.entry_unconfigured",
    })
  })
})
