import { afterEach, describe, expect, it, vi } from "vitest"
import {
  appRedeemHandoff,
  appSignIn,
  appSignOut,
  appVerifyChallenge,
  deviceLabel,
} from "./app-login"

const tokens = vi.hoisted(() => ({
  open: vi.fn((token: string, label: string | null) =>
    Promise.resolve(token && label ? undefined : undefined)
  ),
  end: vi.fn(() => Promise.resolve()),
}))
vi.mock("@/lib/connection", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  appTokens: tokens,
}))
vi.mock("@/lib/challenge", () => ({
  solveChallenge: vi.fn(() => Promise.resolve("7")),
  challengeHeader: (token: string, nonce: string) => ({ "x-challenge": `${token}.${nonce}` }),
}))

const answer = (status: number, body: Record<string, unknown>) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))
const challenge = { token: "tok", salt: "s", bits: 18, expires_at: "2026-12-12T00:00:00Z" }
const credentials = { email: "a@b.example", password: "x" }

describe("app sign-in", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    tokens.open.mockClear()
    tokens.end.mockClear()
  })

  it("solves the proof of work standing in for Turnstile, then opens the app session", async () => {
    const fetch = vi
      .fn()
      .mockReturnValueOnce(answer(428, { challenge, fallback: "turnstile_unavailable" }))
      .mockReturnValueOnce(answer(200, { token: "medusa" }))
    vi.stubGlobal("fetch", fetch)
    await expect(appSignIn(credentials)).resolves.toBeNull()
    const [, retry] = fetch.mock.calls[1] as [URL, RequestInit]
    expect(new Headers(retry.headers).get("x-turnstile-fallback")).toBe("tok.7")
    expect(tokens.open.mock.calls[0]?.[0]).toBe("medusa")
  })

  it("waits for the code with 2FA on, then trades the verified token", async () => {
    const fetch = vi
      .fn()
      .mockReturnValueOnce(
        answer(200, { token: "first", mfa_challenge: { id: "ch_1", methods: ["totp"] } })
      )
      .mockReturnValueOnce(answer(200, { token: "verified" }))
    vi.stubGlobal("fetch", fetch)
    await expect(appSignIn(credentials)).resolves.toEqual({ id: "ch_1", methods: ["totp"] })
    expect(tokens.open).not.toHaveBeenCalled()

    await appVerifyChallenge({ id: "ch_1", method: "totp", code: "123456" })
    const [url, init] = fetch.mock.calls[1] as [string, RequestInit]
    expect(url).toBe("/auth/mfa/challenges/ch_1/verify")
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer first")
    expect(tokens.open.mock.calls[0]?.[0]).toBe("verified")
  })

  it("fails a wrong password with the backend's status and key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => answer(401, { message: "Invalid email or password" }))
    )
    await expect(appSignIn(credentials)).rejects.toMatchObject({ status: 401 })
    expect(tokens.open).not.toHaveBeenCalled()
  })

  it("redeems the entry gate's handoff for the app session", async () => {
    const fetch = vi.fn().mockReturnValueOnce(answer(200, { token: "medusa" }))
    vi.stubGlobal("fetch", fetch)
    await expect(appRedeemHandoff("qth1.h")).resolves.toBeNull()
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("/auth/app-handoff")
    expect(init.method).toBe("POST")
    expect(JSON.parse(init.body as string)).toEqual({ handoff: "qth1.h" })
    expect(tokens.open.mock.calls[0]?.[0]).toBe("medusa")
  })

  it("keeps the handoff's token for the 2FA code when the shop asks one", async () => {
    const fetch = vi
      .fn()
      .mockReturnValueOnce(
        answer(200, {
          token: "waiting",
          mfa_required: true,
          mfa_challenge: { id: "ch_2", methods: ["totp"] },
        })
      )
      .mockReturnValueOnce(answer(200, { token: "verified" }))
    vi.stubGlobal("fetch", fetch)
    await expect(appRedeemHandoff("qth1.h")).resolves.toEqual({ id: "ch_2", methods: ["totp"] })
    expect(tokens.open).not.toHaveBeenCalled()

    await appVerifyChallenge({ id: "ch_2", method: "totp", code: "123456" })
    const [, init] = fetch.mock.calls[1] as [string, RequestInit]
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer waiting")
    expect(tokens.open.mock.calls[0]?.[0]).toBe("verified")
  })

  it("fails a used or expired handoff with the shop's key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => answer(401, { type: "unauthorized", message: "staff_app.handoff_invalid" }))
    )
    await expect(appRedeemHandoff("qth1.h")).rejects.toMatchObject({
      status: 401,
      code: "staff_app.handoff_invalid",
    })
    expect(tokens.open).not.toHaveBeenCalled()
  })

  it("signs out through the token store", async () => {
    await appSignOut()
    expect(tokens.end).toHaveBeenCalledTimes(1)
  })

  it("names the device from its user agent, at most 60 characters", () => {
    const agent =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    expect(deviceLabel(agent)).toBe("Safari 18 · iOS")
  })
})
