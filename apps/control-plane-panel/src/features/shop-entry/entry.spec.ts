import { afterEach, describe, expect, it, vi } from "vitest"
import { REMEMBERED_KEY, initialShopNo, rememberShopNo, resolveEntry, templateUrl } from "./entry"

const answer = (status: number, body: unknown = {}) =>
  vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })))

afterEach(() => {
  window.localStorage.clear()
})

describe("the panel entry (adr/0091)", () => {
  it("builds the address from the template once deployed, asking nobody", async () => {
    const fetcher = answer(500)
    const template = "https://{shop_no}.panel.example.com"
    expect(await resolveEntry("482913", { template, fetcher })).toEqual({
      kind: "go",
      url: "https://482913.panel.example.com/",
    })
    expect(fetcher).not.toHaveBeenCalled()
    expect(templateUrl("https://panel.example.com", "482913")).toBeNull()
    expect(templateUrl("javascript:{shop_no}", "482913")).toBeNull()
    expect(templateUrl("not a url {shop_no}", "482913")).toBeNull()
  })

  it.each(["", "012345", "48291", "48291370", "48291a"])(
    "refuses %j before anything",
    async (no) => {
      const fetcher = answer(200, { url: "http://localhost:10201/" })
      expect(await resolveEntry(no, { template: undefined, fetcher })).toEqual({ kind: "invalid" })
      expect(fetcher).not.toHaveBeenCalled()
    }
  )

  it("asks the local control plane without a template", async () => {
    const fetcher = answer(200, { url: "http://localhost:10201/" })
    expect(await resolveEntry("482913", { template: undefined, fetcher })).toEqual({
      kind: "go",
      url: "http://localhost:10201/",
    })
    expect(fetcher).toHaveBeenCalledWith("/public/shop-entry/482913", expect.anything())
    const outcome = async (fetcher: typeof fetch) =>
      (await resolveEntry("482913", { template: undefined, fetcher })).kind
    expect(await outcome(answer(404))).toBe("not_found")
    expect(await outcome(answer(429))).toBe("busy")
    expect(await outcome(answer(500))).toBe("failed")
    // Only an http(s) address is followed
    expect(await outcome(answer(200, { url: "javascript:alert(1)" }))).toBe("failed")
    expect(await outcome(answer(200, { url: "not a url" }))).toBe("failed")
    expect(await outcome(vi.fn(async () => Promise.reject(new Error("down"))))).toBe("failed")
  })

  it("starts from the address's number, else the one remembered", () => {
    expect(initialShopNo(undefined)).toBe("")
    rememberShopNo("731204")
    expect(window.localStorage.getItem(REMEMBERED_KEY)).toBe("731204")
    expect(initialShopNo(undefined)).toBe("731204")
    expect(initialShopNo("482913")).toBe("482913")
    expect(initialShopNo("0123")).toBe("731204")
  })
})
