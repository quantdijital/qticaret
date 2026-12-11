import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { INTRO_HTML } from "./intro-markup"
import { READY_CAP_MS, introPlan, playIntro } from "./intro"

const { native, shown } = vi.hoisted(() => ({
  native: { value: true },
  shown: vi.fn(() => Promise.resolve()),
}))
vi.mock("../platform", () => ({ isNativeApp: () => native.value }))
vi.mock("@capacitor/core", () => ({ registerPlugin: () => ({ shown }) }))

const env = {
  native: true,
  seen: false,
  hidden: false,
  reducedMotion: false,
  canAnimate: true,
}

describe("introPlan", () => {
  it("plays on a launch of the store app", () => {
    expect(introPlan(env)).toBe("play")
  })

  it("never runs in a browser", () => {
    expect(introPlan({ ...env, native: false })).toBe("skip")
  })

  it("does not run again on a reload in the same session", () => {
    expect(introPlan({ ...env, seen: true })).toBe("skip")
  })

  it("does not run when the app starts in the background", () => {
    expect(introPlan({ ...env, hidden: true })).toBe("skip")
  })

  it("keeps the still mark, without motion, under reduced motion", () => {
    expect(introPlan({ ...env, reducedMotion: true })).toBe("still")
  })

  it("keeps the still mark when the engine cannot animate", () => {
    expect(introPlan({ ...env, canAnimate: false })).toBe("still")
  })
})

describe("playIntro", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "Date"],
    })
    native.value = true
    shown.mockClear()
    sessionStorage.clear()
    document.body.innerHTML = `${INTRO_HTML}<div id="root"></div>`
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ""
  })

  const overlay = () => document.getElementById("app-intro")

  it("does nothing without the overlay (the web build)", () => {
    document.body.innerHTML = `<div id="root"></div>`
    expect(() => {
      playIntro()
    }).not.toThrow()
    expect(shown).not.toHaveBeenCalled()
  })

  it("removes the overlay at once outside the app", () => {
    native.value = false
    playIntro()
    expect(overlay()).toBeNull()
    expect(shown).not.toHaveBeenCalled()
  })

  it("removes the overlay at once on a reload and lets the shell's cover go", () => {
    sessionStorage.setItem("qticaret.intro.v1", "1")
    playIntro()
    expect(overlay()).toBeNull()
    expect(shown).toHaveBeenCalledOnce()
  })

  it("is hidden from assistive tech", () => {
    expect(overlay()?.getAttribute("aria-hidden")).toBe("true")
    expect(overlay()?.hasAttribute("inert")).toBe(true)
  })

  it("holds the still mark until the app has rendered, then goes", async () => {
    // jsdom has no Web Animations: the still path, as under reduced motion
    playIntro()
    await vi.advanceTimersByTimeAsync(1000)
    expect(shown).toHaveBeenCalledOnce()
    expect(overlay()).not.toBeNull()

    document.getElementById("root")?.append(document.createElement("main"))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()).toBeNull()
    // Marked for the session: a reload does not play it again
    expect(sessionStorage.getItem("qticaret.intro.v1")).toBe("1")
  })

  it("plays once React has rendered, then lifts away", async () => {
    const animate = vi.fn(() => ({ finished: Promise.resolve() }))
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true })
    // jsdom lays nothing out: the rig at the iPhone's mark size (one unit = 1.24px)
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ x: 70, y: 380, width: 665 * 1.24, height: 80 * 1.24 }))
    try {
      playIntro()
      await vi.advanceTimersByTimeAsync(100)
      // Still on the splash's still mark: the motion waits for the app's first render
      expect(animate).not.toHaveBeenCalled()
      document.getElementById("root")?.append(document.createElement("main"))
      await vi.advanceTimersByTimeAsync(1000)
      // The slash, "UANT", the camera, TİCARET; then the stage and the overlay leave
      expect(animate).toHaveBeenCalledTimes(6)
      expect(overlay()).toBeNull()
    } finally {
      rect.mockRestore()
      Reflect.deleteProperty(HTMLElement.prototype, "animate")
    }
  })

  it("goes at the cap however slow the app is", async () => {
    playIntro()
    await vi.advanceTimersByTimeAsync(READY_CAP_MS - 100)
    expect(overlay()).not.toBeNull()
    await vi.advanceTimersByTimeAsync(200)
    expect(overlay()).toBeNull()
  })
})
