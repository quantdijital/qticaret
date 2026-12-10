import { afterEach, describe, expect, it, vi } from "vitest"
import {
  OLD_REMEMBERED_KEY,
  REMEMBERED_KEY,
  initialCode,
  rememberCode,
  resolveEntry,
  templateSuffix,
  templateUrl,
} from "./entry"

const answer = (status: number, body: unknown = {}) =>
  vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })))

const TEMPLATE = "https://{code}.platform.example"

afterEach(() => {
  window.localStorage.clear()
})

describe("the redirect page (adr/0091 addendum 2026-12-02)", () => {
  it("builds the panel's address from the template once deployed, asking nobody", async () => {
    const fetcher = answer(500)
    expect(await resolveEntry(" Bicak-Atolyesi ", { template: TEMPLATE, fetcher })).toEqual({
      kind: "go",
      url: "https://bicak-atolyesi.platform.example/",
    })
    expect(fetcher).not.toHaveBeenCalled()
    expect(templateUrl("https://platform.example", "atolye")).toBeNull()
    expect(templateUrl("javascript:{code}", "atolye")).toBeNull()
    expect(templateUrl("not a url {code}", "atolye")).toBeNull()
    // Only a code goes into the host: nothing that could move the address elsewhere
    expect(templateUrl(TEMPLATE, "evil.example/x")).toBeNull()
    expect(templateUrl("https://{shop_no}.panel.platform.example", "atolye")).toBeNull()
  })

  it("never asks a server from a deployed build that lacks its template", async () => {
    const fetcher = answer(200, { url: "http://localhost:10201/" })
    expect(await resolveEntry("atolye", { template: undefined, local: false, fetcher })).toEqual({
      kind: "failed",
    })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it("shows what follows the code in the template's host", () => {
    expect(templateSuffix(TEMPLATE)).toBe(".platform.example")
    expect(templateSuffix(undefined)).toBeNull()
    expect(templateSuffix("https://panel.example/{code}")).toBeNull()
  })

  it.each(["", "ab", "1abc", "abc-", "a--b", "bıçak", "482913", "x".repeat(31)])(
    "refuses %j as no code, before anything",
    async (code) => {
      const fetcher = answer(200, { url: "http://localhost:10201/" })
      expect(await resolveEntry(code, { template: TEMPLATE, fetcher })).toEqual({
        kind: "invalid",
      })
      expect(fetcher).not.toHaveBeenCalled()
    }
  )

  it.each(["panel", "files", "www", "yonetim", "atolye-vitrin"])(
    "refuses the platform's own name %j, before anything",
    async (code) => {
      const fetcher = answer(200, { url: "http://localhost:10201/" })
      expect(await resolveEntry(code, { template: undefined, fetcher })).toEqual({
        kind: "reserved",
      })
      expect(fetcher).not.toHaveBeenCalled()
    }
  )

  it("asks the local control plane without a template", async () => {
    const fetcher = answer(200, { url: "http://localhost:10201/" })
    expect(await resolveEntry("atolye", { template: undefined, fetcher })).toEqual({
      kind: "go",
      url: "http://localhost:10201/",
    })
    expect(fetcher).toHaveBeenCalledWith("/public/shop-entry/atolye", expect.anything())
    const outcome = async (fetcher: typeof fetch) =>
      (await resolveEntry("atolye", { template: undefined, fetcher })).kind
    expect(await outcome(answer(404))).toBe("not_found")
    expect(await outcome(answer(429))).toBe("busy")
    expect(await outcome(answer(500))).toBe("failed")
    // Only an http(s) address is followed
    expect(await outcome(answer(200, { url: "javascript:alert(1)" }))).toBe("failed")
    expect(await outcome(answer(200, { url: "not a url" }))).toBe("failed")
    // Only this machine: the lookup exists for local shops alone
    expect(await outcome(answer(200, { url: "https://elsewhere.example/" }))).toBe("failed")
    expect(await outcome(vi.fn(async () => Promise.reject(new Error("down"))))).toBe("failed")
  })

  it("starts from the address's code, else the one remembered; an old number is dropped", () => {
    window.localStorage.setItem(OLD_REMEMBERED_KEY, "482913")
    expect(initialCode(undefined)).toBe("")
    expect(window.localStorage.getItem(OLD_REMEMBERED_KEY)).toBeNull()
    rememberCode("atolye")
    expect(window.localStorage.getItem(REMEMBERED_KEY)).toBe("atolye")
    expect(initialCode(undefined)).toBe("atolye")
    expect(initialCode("bicak-atolyesi")).toBe("bicak-atolyesi")
    expect(initialCode("panel")).toBe("atolye")
  })
})
