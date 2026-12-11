import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { closeOpenSheet } from "@/features/native/back-button"
import { PULL_TRIGGER, depthOf, phoneTransition, pullReach } from "./phone-transitions"
import { saveTabScroll, savedTabScroll } from "./tab-scroll"

function screen({ phone, still = false }: { phone: boolean; still?: boolean }) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query.includes("max-width") ? phone : query.includes("reduce") ? still : false,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList
  )
}

const go = (from: string, to: string) =>
  phoneTransition({
    fromLocation: { pathname: from },
    toLocation: { pathname: to },
    pathChanged: from !== to,
  })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the phone's slide between screens", () => {
  beforeEach(() => {
    screen({ phone: true })
  })

  it("pushes a deeper screen of the same tab and pops back", () => {
    expect(go("/orders", "/orders/order_1")).toEqual(["push"])
    expect(go("/orders/order_1", "/orders")).toEqual(["pop"])
    expect(go("/more", "/reports")).toEqual(["push"])
    expect(go("/settings/shipping", "/more")).toEqual(["pop"])
  })

  it("does not slide between tabs, nor for a filter in the address", () => {
    expect(go("/orders", "/products")).toBe(false)
    expect(go("/orders/order_1", "/customers/cus_1")).toBe(false)
    expect(go("/orders", "/orders")).toBe(false)
  })

  it("stays still with reduced motion and wider than a phone", () => {
    screen({ phone: true, still: true })
    expect(go("/orders", "/orders/order_1")).toBe(false)
    screen({ phone: false })
    expect(go("/orders", "/orders/order_1")).toBe(false)
  })

  it("counts a tab's own screen as its top", () => {
    expect(depthOf("/")).toBe(0)
    expect(depthOf("/orders/")).toBe(0)
    expect(depthOf("/orders/returns")).toBe(2)
  })
})

describe("pull to refresh", () => {
  it("follows the finger at half its travel, up to a stop", () => {
    expect(pullReach(-20)).toBe(0)
    expect(pullReach(100)).toBe(50)
    expect(pullReach(2 * PULL_TRIGGER)).toBe(PULL_TRIGGER)
    expect(pullReach(1000)).toBe(96)
  })
})

describe("each tab's place", () => {
  it("comes back only to the screen it was kept on", () => {
    vi.stubGlobal("scrollY", 640)
    saveTabScroll("orders", "/orders?stage=to_ship")
    expect(savedTabScroll("orders", "/orders?stage=to_ship")).toBe(640)
    expect(savedTabScroll("orders", "/orders")).toBeNull()
    expect(savedTabScroll("products", "/products")).toBeNull()
  })
})

describe("back with a sheet open", () => {
  it("closes the sheet on top instead of leaving the screen", () => {
    expect(closeOpenSheet()).toBe(false)
    const sheet = document.createElement("div")
    sheet.setAttribute("role", "dialog")
    sheet.setAttribute("data-state", "open")
    document.body.append(sheet)
    const escape = vi.fn()
    document.addEventListener("keydown", (event) => {
      escape(event.key)
    })
    expect(closeOpenSheet()).toBe(true)
    expect(escape).toHaveBeenCalledWith("Escape")
    sheet.remove()
  })
})
