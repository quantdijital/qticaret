import { afterEach, describe, expect, it, vi } from "vitest"

const plugin = vi.hoisted(() => ({
  impact: vi.fn<(options: { style: string }) => Promise<void>>(() => Promise.resolve()),
  notification: vi.fn<(options: { type: string }) => Promise<void>>(() => Promise.resolve()),
}))
const native = vi.hoisted(() => ({ on: false, available: true }))

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => native.on,
    isPluginAvailable: (name: string) => native.available && name === "Haptics",
    Plugins: { Haptics: plugin },
  },
}))

const { hapticLight, hapticSuccess } = await import("./haptics")

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  plugin.impact.mockClear()
  plugin.notification.mockClear()
})

describe("haptics", () => {
  it("does nothing on the web", async () => {
    native.on = false
    hapticLight()
    hapticSuccess()
    await settle()
    expect(plugin.impact).not.toHaveBeenCalled()
    expect(plugin.notification).not.toHaveBeenCalled()
  })

  it("does nothing in an app build without the plugin", async () => {
    native.on = true
    native.available = false
    hapticLight()
    await settle()
    expect(plugin.impact).not.toHaveBeenCalled()
  })

  it("taps lightly and rings a success in the app", async () => {
    native.on = true
    native.available = true
    hapticLight()
    hapticSuccess()
    await vi.waitFor(() => {
      expect(plugin.impact).toHaveBeenCalledWith({ style: "LIGHT" })
      expect(plugin.notification).toHaveBeenCalledWith({ type: "SUCCESS" })
    })
  })
})
