/**
 * The store app's opening (adr/0094): the native splash's "Q/" opens into
 * the "QUANT / TİCARET" wordmark. This is the overlay's markup and its
 * still first frame, written into the app build's `index.html` (vite.config
 * `appIntro`) so the page's very first paint already matches the native
 * splash; `intro.ts` animates it once the bundle runs. Outlined letters
 * from `docs/marka/wordmark-light.svg` (Hanken Grotesk ExtraBold, SIL OFL
 * 1.1): no font file. Everything is in the wordmark's units (665 × 80, cap
 * height 56, baseline 74); `--u` is one unit in CSS px.
 */

/** The slash's slant: 0.4 across per unit up (atan 0.4). */
export const SLANT_DEG = 21.8014
/** Where the slash sits beside the Q in the mark, from its wordmark place. */
export const MARK_SLASH_DX = -218.788
/** How far right "UANT" waits under the curtain in the mark. */
export const UANT_DX = 36
/** The left edge of TİCARET's window: the slash's right edge on the baseline. */
const CLIP_X = 299
/** How far left TİCARET waits behind the slash: wholly out of its window. */
export const TICARET_DX = -366

const Q =
  "M27.08 75.37Q19.12 75.37 12.98 71.71Q6.83 68.05 3.41 61.47Q0.00 54.88 0.00 46.04Q0.00 37.20 3.41 30.61Q6.83 24.03 12.94 20.33Q19.04 16.63 27.08 16.63Q35.19 16.63 41.30 20.29Q47.40 23.95 50.82 30.53Q54.23 37.12 54.23 46.04Q54.23 54.88 50.78 61.47Q47.32 68.05 41.22 71.71Q35.11 75.37 27.08 75.37ZM50.78 78.74L27.48 56.32L34.15 49.17L57.61 72.07ZM27.08 64.36Q31.90 64.36 35.35 62.11Q38.81 59.86 40.73 55.72Q42.66 51.58 42.66 46.04Q42.66 40.42 40.73 36.28Q38.81 32.14 35.35 29.89Q31.90 27.64 27.00 27.64Q22.34 27.64 18.80 29.85Q15.27 32.06 13.38 36.16Q11.49 40.26 11.49 46.04Q11.49 51.74 13.38 55.84Q15.27 59.94 18.80 62.15Q22.34 64.36 27.08 64.36Z"
const UANT =
  "M86.90 75.37Q76.05 75.37 70.55 69.98Q65.04 64.60 65.04 53.75L65.04 18.00L76.53 18.00L76.53 52.47Q76.53 56.57 77.34 59.30Q78.14 62.03 80.43 63.39Q82.72 64.76 86.90 64.76Q91.07 64.76 93.28 63.39Q95.49 62.03 96.38 59.30Q97.26 56.57 97.26 52.55L97.26 18.00L108.75 18.00L108.75 53.35Q108.75 64.44 103.21 69.90Q97.66 75.37 86.90 75.37ZM112.20 74.00L135.10 18.00L143.62 18.00L166.51 74.00L153.98 74.00L139.44 35.03L124.73 74.00ZM127.95 63.80L131.56 53.51L147.23 53.51L150.93 63.80ZM172.49 74.00L172.49 18.00L184.30 18.00L209.53 58.90L206.55 58.90L206.55 18.00L218.12 18.00L218.12 74.00L206.23 74.00L181.08 33.02L183.98 33.02L183.98 74.00ZM241.27 74.00L241.27 28.28L224.40 28.28L224.40 18.00L269.72 18.00L269.72 28.28L252.92 28.28L252.92 74.00Z"
const TICARET =
  "M355.19 74.00L355.19 28.28L338.32 28.28L338.32 18.00L383.63 18.00L383.63 28.28L366.84 28.28L366.84 74.00ZM390.16 74.00L390.16 18.00L401.65 18.00L401.65 74.00ZM437.35 75.37Q429.32 75.37 423.21 71.67Q417.11 67.97 413.69 61.39Q410.28 54.80 410.28 45.96Q410.28 37.12 413.69 30.57Q417.11 24.03 423.21 20.33Q429.32 16.63 437.35 16.63Q446.43 16.63 452.98 21.17Q459.53 25.71 462.42 33.67L451.57 37.60Q449.89 32.86 446.23 30.25Q442.58 27.64 437.35 27.64Q432.61 27.64 429.08 29.85Q425.54 32.06 423.65 36.16Q421.77 40.26 421.77 45.96Q421.77 51.66 423.65 55.80Q425.54 59.94 429.08 62.15Q432.61 64.36 437.35 64.36Q442.58 64.36 446.23 61.71Q449.89 59.06 451.57 54.40L462.42 58.33Q459.53 66.21 452.98 70.79Q446.43 75.37 437.35 75.37ZM464.78 74.00L487.68 18.00L496.20 18.00L519.10 74.00L506.56 74.00L492.02 35.03L477.32 74.00ZM480.53 63.80L484.15 53.51L499.81 53.51L503.51 63.80ZM525.21 74.00L525.21 18.00L544.33 18.00Q551.24 18.00 555.45 20.01Q559.67 22.02 561.64 25.71Q563.61 29.41 563.61 34.39Q563.61 42.34 559.07 46.60Q554.53 50.86 546.26 51.34Q544.17 51.34 542.16 51.34Q540.15 51.34 538.86 51.34L536.69 51.34L536.69 74.00ZM555.33 74.00L541.43 50.06L553.25 48.69L568.67 74.00ZM536.69 41.06L543.12 41.06Q545.45 41.06 547.50 40.58Q549.55 40.09 550.79 38.69Q552.04 37.28 552.04 34.55Q552.04 31.74 550.79 30.41Q549.55 29.09 547.50 28.69Q545.45 28.28 543.12 28.28L536.69 28.28ZM575.29 74.00L575.29 18.00L612.73 18.00L612.73 28.28L586.78 28.28L586.78 40.09L611.21 40.09L611.21 50.38L586.78 50.38L586.78 63.72L612.73 63.72L612.73 74.00ZM634.72 74.00L634.72 28.28L617.85 28.28L617.85 18.00L663.16 18.00L663.16 28.28L646.37 28.28L646.37 74.00ZM390.16 0H401.65V12H390.16Z"
const SLASH = "M288.72 74.00L298.72 74.00L328.32 0.00L318.32 0.00Z"
/** White, from the slash's middle rightwards: hides "UANT" until the slash passes it. */
const CURTAIN = "M291.32 80L323.32 0L723.32 0L723.32 80Z"

const svg = (paths: string) => `<svg viewBox="0 0 665 80" focusable="false">${paths}</svg>`
const ink = (d: string) => `<path fill="#131311" d="${d}"/>`

/**
 * The first frame, by platform (both white, as the native splash):
 * - iOS (`-webkit-touch-callout` is WebKit-on-iOS only): `splash.svg`, a
 *   2732 square drawn aspect-fill, so its side is the screen's longer one
 *   (S); the Q's left edge sits 218.56/2732 S left of the middle, the
 *   slash's top 152.38/2732 S above it, at 3.9908/2732 S per unit.
 * - Android 12+: the adaptive icon's foreground (1024 = 108dp) drawn D
 *   wide in the middle of the window; Q left 290.13, slash top 357.30, at
 *   4.0514/1024 D per unit. D = 285dp, measured on the system splash
 *   (emulator, API 37, 420 dpi: the mark 325 px wide).
 */
const CSS = `
#app-intro{position:fixed;inset:0;z-index:2147483647;overflow:hidden;background:#fff;
--D:285px;--u:calc(var(--D)*0.0039564);--x0:calc(50vw - var(--D)*0.21667);--y0:calc(50vh - var(--D)*0.15107);
animation:app-intro-gone .3s linear 8s forwards}
@supports (-webkit-touch-callout:none){#app-intro{--S:max(100vw,100vh);--u:calc(var(--S)*0.00146076);
--x0:calc(50vw - var(--S)*0.08);--y0:calc(50vh - var(--S)*0.055776)}}
@keyframes app-intro-gone{to{opacity:0;visibility:hidden}}
#app-intro .ai-stage{position:absolute;inset:0}
#app-intro .ai-rig{position:absolute;left:var(--x0);top:var(--y0);transform-origin:0 0}
#app-intro .ai-rig,#app-intro .ai-l,#app-intro svg{width:calc(665*var(--u));height:calc(80*var(--u))}
#app-intro .ai-l,#app-intro svg{position:absolute;left:0;top:0;display:block;overflow:visible}
#app-intro .ai-uant{transform:translateX(calc(${UANT_DX}*var(--u)))}
#app-intro .ai-slash{transform:translateX(calc(${MARK_SLASH_DX}*var(--u)))}
#app-intro .ai-clip{left:calc(${CLIP_X}*var(--u));width:calc(400*var(--u));overflow:hidden;
transform-origin:0 calc(74*var(--u));transform:skewX(-${SLANT_DEG}deg)}
#app-intro .ai-tic{left:calc(-${CLIP_X}*var(--u));transform-origin:calc(${CLIP_X}*var(--u)) calc(74*var(--u));
transform:skewX(${SLANT_DEG}deg) translateX(calc(${TICARET_DX}*var(--u)))}
`.replace(/\n/g, "")

/** Injected right after `<body>` in the app build; hidden from assistive tech, never focusable. */
export const INTRO_HTML =
  `<style>${CSS}</style>` +
  `<div id="app-intro" aria-hidden="true" inert><div class="ai-stage"><div class="ai-rig">` +
  svg(ink(Q)) +
  `<div class="ai-l ai-uant">${svg(ink(UANT))}</div>` +
  `<div class="ai-l ai-slash">${svg(`<path fill="#fff" d="${CURTAIN}"/><path fill="#EE4E29" d="${SLASH}"/>`)}</div>` +
  `<div class="ai-l ai-clip"><div class="ai-l ai-tic">${svg(ink(TICARET))}</div></div>` +
  `</div></div></div>`
