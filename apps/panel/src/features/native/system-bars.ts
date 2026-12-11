import { SystemBarType, SystemBars, SystemBarsStyle } from "@capacitor/core"
import { isNativeApp } from "./platform"

/**
 * The status bar's clock and icons in the store app (adr/0094 §9): light
 * on a dark surface, dark on a light one. The app draws edge to edge, so
 * what sits under the status bar is the panel's own top surface: the
 * sign-in strip (the menu's colour), the top bar (the card's colour) or a
 * full-screen page, in the shop's theme and either mode. Following the
 * device's mode instead would draw dark icons on the dark sign-in strip.
 */

export type BarStyle = "dark" | "light"

/** sRGB relative luminance (WCAG), 0 black … 1 white. */
export function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/**
 * The bar style for a surface colour: the icons take whichever of white and
 * black contrasts more (the luminance where both contrast equally, ~0.179).
 */
export function barStyleFor(rgb: [number, number, number]): BarStyle {
  return luminance(rgb) < 0.179 ? "dark" : "light"
}

let canvas: CanvasRenderingContext2D | null | undefined

/**
 * Any CSS colour as sRGB bytes (the theme writes oklch, which computed
 * styles keep as oklch): painted on a 1×1 canvas and read back. Null for
 * a transparent colour, so the caller looks at what lies beneath.
 */
function toRgb(color: string): [number, number, number] | null {
  if (canvas === undefined) {
    canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  }
  if (!canvas) {
    return null
  }
  canvas.clearRect(0, 0, 1, 1)
  canvas.fillStyle = color
  canvas.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
  return a === 0 ? null : [r ?? 0, g ?? 0, b ?? 0]
}

/** The colour the user sees at the very top of the screen. */
function topSurface(): [number, number, number] | null {
  let el = document.elementFromPoint(window.innerWidth / 2, 1)
  while (el) {
    const rgb = toRgb(getComputedStyle(el).backgroundColor)
    if (rgb) {
      return rgb
    }
    el = el.parentElement
  }
  return toRgb(getComputedStyle(document.body).backgroundColor)
}

/**
 * Keeps the status bar's icons readable for the app's life: checked again
 * once a frame at most after the page or its colours change, and the
 * plugin is told only when the style flips.
 */
export function followTopSurface(): void {
  if (!isNativeApp()) {
    return
  }
  let current: BarStyle | null = null
  let queued = false
  const check = () => {
    queued = false
    const rgb = topSurface()
    const next = rgb ? barStyleFor(rgb) : null
    if (next && next !== current) {
      current = next
      void SystemBars.setStyle({
        style: next === "dark" ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
        bar: SystemBarType.StatusBar,
      }).catch(() => {
        // An older shell without the plugin keeps its default style
        current = null
      })
    }
  }
  const queue = () => {
    if (!queued) {
      queued = true
      requestAnimationFrame(check)
    }
  }
  new MutationObserver(queue).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style"],
    childList: true,
    subtree: true,
  })
  queue()
}
