/**
 * A device's name in one's own device list (adr/0094 §4): "iPhone ·
 * Safari", "Android · Chrome", "Mac · Chrome". The system and the browser
 * only, no version: the member tells their phone from their laptop. The
 * service worker words a renewed subscription the same way (public/sw.js).
 */

// Order matters: Edge and Samsung also say Chrome, Chrome also says Safari
const BROWSERS: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, "Edge"],
  [/OPR\//, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/YaBrowser\//, "Yandex"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
]

const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPod/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Mac OS X|Macintosh/, "Mac"],
  [/Linux/, "Linux"],
]

const FALLBACK = { system: "Cihaz", browser: "Tarayıcı" }

/**
 * The label for this browser. An iPad that says it is a Mac (iPadOS's
 * desktop mode) is known by its touch points.
 */
export function deviceLabel(agent: string, touchPoints = 0): string {
  const named = SYSTEMS.find(([pattern]) => pattern.test(agent))?.[1]
  const system = named === "Mac" && touchPoints > 1 ? "iPad" : (named ?? FALLBACK.system)
  const browser = BROWSERS.find(([pattern]) => pattern.test(agent))?.[1] ?? FALLBACK.browser
  return `${system} · ${browser}`
}
