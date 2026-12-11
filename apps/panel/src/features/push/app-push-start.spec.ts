import { beforeEach, describe, expect, it, vi } from "vitest"
import { startAppPush } from "./app-push-start"

const env = vi.hoisted(() => ({ native: true }))
const settle = vi.hoisted(() => vi.fn(() => Promise.resolve()))
const channel = vi.hoisted(() => vi.fn(() => Promise.resolve()))
const resume = vi.hoisted(() => ({ listener: null as null | (() => void) }))

vi.mock("@/features/native/platform", () => ({ isNativeApp: () => env.native }))
vi.mock("./app-push", () => ({ settleForgottenRecord: settle }))
vi.mock("./app-push-display", () => ({ createShopChannel: channel }))
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: (name: string, listener: () => void) => {
      if (name === "resume") {
        resume.listener = listener
      }
      return Promise.resolve({ remove: () => Promise.resolve() })
    },
  },
}))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("the store app's push as the app starts", () => {
  beforeEach(() => {
    env.native = true
    settle.mockClear()
    channel.mockClear()
    resume.listener = null
  })

  it("makes the channel and drops a left token now and each time the app comes back", async () => {
    startAppPush()
    await flush()
    expect(channel).toHaveBeenCalledTimes(1)
    expect(settle).toHaveBeenCalledTimes(1)
    resume.listener?.()
    expect(settle).toHaveBeenCalledTimes(2)
  })

  it("does nothing on the web panel", async () => {
    env.native = false
    startAppPush()
    await flush()
    expect(channel).not.toHaveBeenCalled()
    expect(settle).not.toHaveBeenCalled()
    expect(resume.listener).toBeNull()
  })
})
