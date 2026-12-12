import { afterEach, describe, expect, it, vi } from "vitest"
import { closeOpenSheet } from "@/features/native/back-button"
import { PULL_TRIGGER, depthOf, pullReach } from "./phone-gestures"
import { phoneTabBack } from "./mobile-tabs"
import { saveTabScroll, savedTabScroll } from "./tab-scroll"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("a screen's place in its tab", () => {
  it("counts a tab's own screen as its top", () => {
    expect(depthOf("/")).toBe(0)
    expect(depthOf("/orders/")).toBe(0)
    expect(depthOf("/orders/returns")).toBe(2)
  })
})

describe("a screen's way back on a phone", () => {
  it("has none on a tab's own screen", () => {
    expect(phoneTabBack("/")).toBeUndefined()
    expect(phoneTabBack("/orders/")).toBeUndefined()
    expect(phoneTabBack("/more")).toBeUndefined()
  })

  it("goes to the tab the screen belongs to, a settings page to Ayarlar", () => {
    expect(phoneTabBack("/products/new")).toEqual({
      to: "/products",
      label: "mobile.tabs.products",
    })
    expect(phoneTabBack("/inventory")).toEqual({ to: "/more", label: "mobile.tabs.more" })
    expect(phoneTabBack("/notifications")).toEqual({ to: "/", label: "mobile.tabs.overview" })
    expect(phoneTabBack("/settings/security")).toEqual({ to: "/settings", label: "settings.title" })
    // Kargo ve teslimat is under Satış now, a menu item, not a settings page
    expect(phoneTabBack("/shipping")).toEqual({ to: "/more", label: "mobile.tabs.more" })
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
