import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { AppLockGate } from "./app-lock-gate"
import { resetAppLockForTests } from "./app-lock-store"

const env = vi.hoisted(() => ({ native: false, loaded: false }))
const device = vi.hoisted(() => ({
  saved: null as string | null,
  outcomes: [] as string[],
}))

vi.mock("./platform", () => ({ isNativeApp: () => env.native, nativePlatform: () => "ios" }))
vi.mock("@capacitor/preferences", () => {
  env.loaded = true
  return { Preferences: { get: () => Promise.resolve({ value: device.saved }) } }
})
vi.mock("@capacitor/app", () => ({
  App: { addListener: () => Promise.resolve({ remove: () => Promise.resolve() }) },
}))
vi.mock("./biometric", () => ({
  canVerify: () => true,
  deviceSecurity: () => Promise.resolve({ kind: "faceId", biometry: true, passcode: true }),
  verifyOwner: () => Promise.resolve(device.outcomes.shift() ?? "ok"),
}))
vi.mock("sonner", () => ({ toast: { info: vi.fn() } }))

describe("AppLockGate", () => {
  beforeEach(() => {
    resetAppLockForTests()
    env.native = true
    device.saved = JSON.stringify({ enabled: true, minutes: 5 })
    device.outcomes = []
  })

  it("draws nothing in a browser and loads no plugin", () => {
    env.native = false
    env.loaded = false
    const { container } = render(<AppLockGate />)
    expect(container).toBeEmptyDOMElement()
    expect(env.loaded).toBe(false)
  })

  it("covers a cold start and opens once the device knows its owner", async () => {
    device.outcomes = ["cancelled", "ok"]
    render(<AppLockGate />)
    // The device asked at once and the person closed it: the panel stays hidden
    const unlock = await screen.findByRole("button", { name: "Kilidi aç" })
    expect(screen.getByRole("dialog", { name: "Panel kilitli" })).toBeInTheDocument()
    await userEvent.click(unlock)
    await vi.waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
  })

  it("says so when the device refused", async () => {
    device.outcomes = ["failed"]
    render(<AppLockGate />)
    expect(await screen.findByRole("alert")).toHaveTextContent("doğrulanamadı")
  })
})
