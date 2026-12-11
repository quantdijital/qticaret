import { registerPlugin } from "@capacitor/core"
import { isNativeApp } from "../platform"
import { MARK_SLASH_DX, SLANT_DEG, TICARET_DX, UANT_DX } from "./intro-markup"

/**
 * The store app's opening (adr/0094): the native splash's "Q/" opens into
 * "QUANT / TİCARET", then lifts away. The overlay (`intro-markup.ts`) is
 * already on screen, matching the splash, when this runs; the app boots
 * underneath it all along. Transform and opacity only, through the Web
 * Animations API, so the compositor runs it.
 *
 * Only on a cold start: a resume never runs the page's code again, and a
 * reload in the same session (signing out) finds the session's mark.
 */

export type IntroPlan = "play" | "still" | "skip"

export interface IntroEnv {
  native: boolean
  /** The page was loaded before in this session (a reload, not a launch). */
  seen: boolean
  /** The app was started in the background (nobody is watching). */
  hidden: boolean
  reducedMotion: boolean
  /** The engine has the Web Animations API. */
  canAnimate: boolean
}

/** Play the opening, keep the still mark until the app is ready, or leave at once. */
export function introPlan(env: IntroEnv): IntroPlan {
  if (!env.native || env.seen || env.hidden) {
    return "skip"
  }
  return env.reducedMotion || !env.canAnimate ? "still" : "play"
}

const SEEN_KEY = "qticaret.intro.v1"
/** However slow the app, the overlay leaves this long after the opening started. */
export const READY_CAP_MS = 4000
/**
 * The motion waits (on the still mark, the splash itself) for React's first
 * render, this long at most: an animation started while the app's start-up
 * work holds the main thread reaches the screen late and jumps ahead.
 */
export const START_CAP_MS = 1500
/** The finished wordmark stays this long before it lifts away. */
const HOLD_MS = 250
/** The still mark (reduced motion) stays at least this long, so it does not flicker. */
const STILL_MIN_MS = 300
const FADE_MS = 320

const EASE_SWEEP = "cubic-bezier(0.7, 0, 0.18, 1)"
const EASE_CAMERA = "cubic-bezier(0.6, 0, 0.2, 1)"
/** "UANT" closes up on the Q a little ahead of the slash: it unfolds rather than trails */
const EASE_LETTERS = "cubic-bezier(0.5, 0, 0.12, 1)"
const EASE_REVEAL = "cubic-bezier(0.16, 1.18, 0.4, 1)"

function remembered(): boolean {
  try {
    const seen = sessionStorage.getItem(SEEN_KEY) === "1"
    sessionStorage.setItem(SEEN_KEY, "1")
    return seen
  } catch {
    // No storage: every load counts as a launch
    return false
  }
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)))

/** Resolves once React has put something in `#root`, or at the cap. */
function appReady(deadline: number): Promise<void> {
  const root = document.getElementById("root")
  if (!root || root.childElementCount > 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const done = () => {
      observer.disconnect()
      clearTimeout(timer)
      resolve()
    }
    const observer = new MutationObserver(() => {
      if (root.childElementCount > 0) {
        done()
      }
    })
    observer.observe(root, { childList: true })
    const timer = setTimeout(done, deadline - Date.now())
  })
}

/** The app is ready (or the cap passed) and the overlay has been up at least `minMs`. */
async function leave(overlay: HTMLElement, minMs: number, deadline: number): Promise<void> {
  await Promise.all([appReady(deadline), wait(minMs)])
  overlay.style.pointerEvents = "none"
  const stage = overlay.firstElementChild
  if (typeof overlay.animate === "function") {
    if (!prefersReducedMotion() && stage instanceof HTMLElement) {
      stage.animate([{ transform: "none" }, { transform: "translateY(-14px) scale(0.985)" }], {
        duration: FADE_MS,
        easing: "cubic-bezier(0.4, 0, 1, 1)",
        fill: "forwards",
      })
    }
    const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: FADE_MS,
      easing: "ease-in",
      fill: "forwards",
    })
    await fade.finished.catch(() => undefined)
  }
  overlay.remove()
}

const tx = (px: number) => `translateX(${px}px)`

/** The sweep, the camera pulling back, TİCARET sliding out; resolves when the wordmark stands. */
async function play(overlay: HTMLElement): Promise<void> {
  const rig = overlay.querySelector<HTMLElement>(".ai-rig")
  const uant = overlay.querySelector<HTMLElement>(".ai-uant")
  const slash = overlay.querySelector<HTMLElement>(".ai-slash")
  const tic = overlay.querySelector<HTMLElement>(".ai-tic")
  if (!rig || !uant || !slash || !tic) {
    return
  }
  // One wordmark unit in px, and where the rig's corner (unit 0,0) is now
  const box = rig.getBoundingClientRect()
  const u0 = box.width / 665
  if (!(u0 > 0)) {
    // Not laid out (no size): nothing to move, the still mark simply goes
    return
  }
  const width = overlay.clientWidth
  // The finished wordmark: 74 % of the width, 340px at most, middle of the screen;
  // its cap height's middle (unit 46) stays at the mark's height
  const u1 = Math.min(width * 0.74, 340) / 663.16
  const scale = u1 / u0
  const x1 = (width - 663.16 * u1) / 2
  const y1 = box.top + 46 * u0 - 46 * u1
  const camera = `translate(${x1 - box.left}px, ${y1 - box.top}px) scale(${scale})`

  const timing = (delay: number, duration: number, easing: string): KeyframeAnimationOptions => ({
    delay,
    duration,
    easing,
    fill: "both",
  })
  const sweep = timing(140, 640, EASE_SWEEP)
  const animations = [
    slash.animate([{ transform: tx(MARK_SLASH_DX * u0) }, { transform: tx(0) }], sweep),
    uant.animate(
      [{ transform: tx(UANT_DX * u0) }, { transform: tx(0) }],
      timing(140, 640, EASE_LETTERS)
    ),
    rig.animate([{ transform: "none" }, { transform: camera }], timing(140, 820, EASE_CAMERA)),
    tic.animate(
      [
        { transform: `skewX(${SLANT_DEG}deg) ${tx(TICARET_DX * u0)}` },
        { transform: `skewX(${SLANT_DEG}deg) ${tx(0)}` },
      ],
      timing(700, 520, EASE_REVEAL)
    ),
  ]
  await Promise.all(animations.map((a) => a.finished.catch(() => undefined)))
}

/**
 * Runs the opening in the store app on a launch, or clears the overlay
 * away. Called first thing in `main.tsx`; never throws, never waits.
 */
export function playIntro(): void {
  const overlay = document.getElementById("app-intro")
  if (!overlay) {
    return
  }
  const deadline = Date.now() + READY_CAP_MS
  const plan = introPlan({
    native: isNativeApp(),
    seen: remembered(),
    hidden: document.visibilityState === "hidden",
    reducedMotion: prefersReducedMotion(),
    canAnimate: typeof overlay.animate === "function",
  })
  if (plan === "skip") {
    overlay.remove()
    tellShell()
    return
  }
  const run = painted().then(() => {
    // The overlay is on screen: the shell's launch screen above it can go (the same picture)
    tellShell()
    return plan === "play"
      ? appReady(Math.min(deadline, Date.now() + START_CAP_MS))
          .then(painted)
          .then(() => play(overlay))
          .then(() => leave(overlay, HOLD_MS, deadline))
      : leave(overlay, STILL_MIN_MS, deadline)
  })
  run.catch(() => {
    overlay.remove()
  })
}

interface AppIntroPlugin {
  shown(): Promise<void>
}

/**
 * The shell keeps its launch screen over the page until told (iOS
 * `PanelBridgeViewController`, Android `MainActivity`; 3 s at most), so no
 * blank page shows between the two. An older shell has no such plugin.
 */
function tellShell(): void {
  if (isNativeApp()) {
    registerPlugin<AppIntroPlugin>("AppIntro")
      .shown()
      .catch(() => undefined)
  }
}

/** Resolves once the overlay has been through a frame (two animation frames). */
const painted = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        resolve()
      })
    )
  )
