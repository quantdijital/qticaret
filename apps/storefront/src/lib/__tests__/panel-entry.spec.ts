import { afterEach, describe, expect, it, vi } from "vitest"
import { isStorefrontOpenPath } from "../maintenance/rules"
import { panelEntryTarget } from "../panel-entry"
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

const PANEL = "https://atolye.platform.example"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

const base = () => {
  vi.stubEnv("MEDUSA_BACKEND_URL", "http://localhost:9000")
  vi.stubEnv("STOREFRONT_ORIGIN", "http://localhost:8000")
}

describe("the panel shortcut (/yonetim, /admin; adr/0091 addendum 2026-12-02)", () => {
  it("sends to the shop's own panel, the configured origin only", () => {
    expect(panelEntryTarget([PANEL])).toBe(`${PANEL}/`)
    expect(panelEntryTarget([])).toBeNull()
  })

  it("goes straight to PANEL_ORIGIN, asking the backend nothing", async () => {
    base()
    vi.stubEnv("NODE_ENV", "test")
    // A path on the setting is dropped: only its origin is a target
    vi.stubEnv("PANEL_ORIGIN", `${PANEL}/elsewhere?x=1`)
    const fetcher = vi.fn()
    vi.stubGlobal("fetch", fetcher)
    const set = await import("../panel-entry")
    expect(() => set.goToPanelEntry()).toThrow(`NEXT_REDIRECT ${PANEL}/`)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it("is a 404 deployed without a panel, the dev panel in development", async () => {
    base()
    vi.stubEnv("NODE_ENV", "test")
    vi.stubEnv("PANEL_ORIGIN", "")
    const unset = await import("../panel-entry")
    expect(() => unset.goToPanelEntry()).toThrow("NEXT_NOT_FOUND")

    vi.resetModules()
    vi.stubEnv("NODE_ENV", "development")
    const dev = await import("../panel-entry")
    expect(() => dev.goToPanelEntry()).toThrow("NEXT_REDIRECT http://localhost:5173/")
  })

  it("is the storefront's own address, open while the shop is dark", () => {
    for (const path of ["/yonetim", "/admin"]) {
      expect(isSystemPath(path)).toBe(true)
      expect(isStorefrontOpenPath(path)).toBe(true)
    }
    expect(isStorefrontOpenPath("/yonetim/x")).toBe(false)
  })
})
