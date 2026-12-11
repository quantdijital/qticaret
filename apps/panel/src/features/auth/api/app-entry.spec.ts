import { afterEach, describe, expect, it, vi } from "vitest"
import { ENTRY_CODE_INVALID, entryBase, entryShops, requestEntryCode } from "./app-entry"

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

describe("app entry gate", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("takes only an https gate address", () => {
    expect(entryBase("https://cp.example/x")).toBe("https://cp.example")
    expect(entryBase("ftp://cp.example")).toBeNull()
    expect(entryBase(" ")).toBeNull()
  })

  it("asks a code and reads the shops for the right code", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "https://cp.example")
    const fetch = vi
      .fn()
      .mockReturnValueOnce(json(202, { sent: true }))
      .mockReturnValueOnce(
        json(200, {
          shops: [{ code: "demo", name: "Demo", panel_url: "https://demo.example" }],
        })
      )
    await requestEntryCode("a@b.example", fetch)
    const shops = await entryShops("a@b.example", "123456", fetch)
    expect(fetch.mock.calls[0]?.[0]).toBe("https://cp.example/public/app-entry/code")
    expect(fetch.mock.calls[1]?.[0]).toBe("https://cp.example/public/app-entry/shops")
    expect(JSON.parse((fetch.mock.calls[1]?.[1] as RequestInit).body as string)).toEqual({
      email: "a@b.example",
      code: "123456",
    })
    expect(shops).toEqual([{ code: "demo", name: "Demo", panel_url: "https://demo.example" }])
  })

  it("fails a wrong code with the control plane's key", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "https://cp.example")
    const fetch = vi.fn(() => json(400, { type: "invalid_data", message: ENTRY_CODE_INVALID }))
    await expect(entryShops("a@b.example", "000000", fetch)).rejects.toMatchObject({
      status: 400,
      code: ENTRY_CODE_INVALID,
    })
  })

  it("says so when the build has no gate address", async () => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "")
    await expect(requestEntryCode("a@b.example", vi.fn())).rejects.toMatchObject({
      code: "app.entry_unconfigured",
    })
  })
})
