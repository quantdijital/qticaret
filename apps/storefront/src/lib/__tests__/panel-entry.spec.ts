import { afterEach, describe, expect, it, vi } from "vitest"
import { isStorefrontOpenPath } from "../maintenance/rules"
import { panelEntryTarget, shopNoOf } from "../panel-entry"
import { isSystemPath } from "../seo/paths"

const navigation = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  }),
}))
vi.mock("next/navigation", () => navigation)

const ENTRY = "https://panel.example.com/shop-entry"

const answer = (body: unknown, status = 200) =>
  vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe("the panel shortcut (/yonetim, /admin)", () => {
  it("sends to the configured entry with the shop's number", () => {
    expect(panelEntryTarget(ENTRY, "482913")).toBe(`${ENTRY}?no=482913`)
    expect(panelEntryTarget(ENTRY, null)).toBe(ENTRY)
    // A number of any other shape is left out, never passed on
    expect(panelEntryTarget(ENTRY, '48291"><x')).toBe(ENTRY)
    expect(panelEntryTarget(undefined, "482913")).toBeNull()
  })

  it("reads the number from the backend's public sign-in settings", async () => {
    const fetcher = answer({ turnstile: {}, shop_no: "482913" })
    expect(await shopNoOf("http://localhost:9000", fetcher)).toBe("482913")
    // Kept five minutes (Next's data cache): a bot on /admin does not reach the backend each time
    expect(fetcher).toHaveBeenCalledWith(
      "http://localhost:9000/admin/public-config",
      expect.objectContaining({ next: { revalidate: 300 } })
    )
    expect(await shopNoOf("http://x", answer({ shop_no: null }))).toBeNull()
    expect(await shopNoOf("http://x", answer({ shop_no: "0123" }))).toBeNull()
    expect(await shopNoOf("http://x", answer({}, 500))).toBeNull()
    expect(
      await shopNoOf(
        "http://x",
        vi.fn(async () => Promise.reject(new Error("down")))
      )
    ).toBeNull()
  })

  it("is a 404 while no entry is configured, a redirect once it is", async () => {
    vi.stubEnv("MEDUSA_BACKEND_URL", "http://localhost:9000")
    vi.stubEnv("STOREFRONT_ORIGIN", "http://localhost:8000")
    vi.stubEnv("PANEL_ENTRY_URL", "")
    const unset = await import("../panel-entry")
    await expect(unset.goToPanelEntry()).rejects.toThrow("NEXT_NOT_FOUND")

    vi.resetModules()
    vi.stubEnv("PANEL_ENTRY_URL", ENTRY)
    vi.stubGlobal("fetch", answer({ shop_no: "731204" }))
    const set = await import("../panel-entry")
    await expect(set.goToPanelEntry()).rejects.toThrow(`NEXT_REDIRECT ${ENTRY}?no=731204`)
    vi.unstubAllGlobals()
  })

  it("is the storefront's own address, open while the shop is dark", () => {
    for (const path of ["/yonetim", "/admin"]) {
      expect(isSystemPath(path)).toBe(true)
      expect(isStorefrontOpenPath(path)).toBe(true)
    }
    expect(isStorefrontOpenPath("/yonetim/x")).toBe(false)
  })
})
