import { afterEach, describe, expect, it, vi } from "vitest"
import { NATIVE_APP_ATTRIBUTE, markNativeApp } from "./platform"

const native = vi.hoisted(() => ({ on: false }))

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => native.on,
    getPlatform: () => (native.on ? "ios" : "web"),
  },
}))

describe("markNativeApp", () => {
  afterEach(() => {
    native.on = false
    document.documentElement.removeAttribute(NATIVE_APP_ATTRIBUTE)
  })

  it("marks the page in the store app, so its app-only styles apply", () => {
    native.on = true

    markNativeApp()

    expect(document.documentElement.hasAttribute(NATIVE_APP_ATTRIBUTE)).toBe(true)
  })

  it("leaves the browser panel unmarked", () => {
    markNativeApp()

    expect(document.documentElement.hasAttribute(NATIVE_APP_ATTRIBUTE)).toBe(false)
  })
})
