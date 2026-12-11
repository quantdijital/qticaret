// Generates the app's icons, splash screens and notification icon from the SVG sources here.
// Run: pnpm --filter @qticaret/panel-app assets   (see README "App icon and splash")
import { readFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const here = dirname(fileURLToPath(import.meta.url))
const app = join(here, "..")
const res = join(app, "android/app/src/main/res")
const ios = join(app, "ios/App/App/Assets.xcassets")

const src = (name) => readFileSync(join(here, name), "utf8")
const icon = src("icon.svg")
const foreground = src("icon-foreground.svg")
const splash = src("splash.svg")
const notification = src("notification.svg")

/** The source's drawing (its <path> elements), to put on another canvas. */
const paths = (svg) => svg.match(/<path [^>]*\/>/g).join("")
/** A square source drawn at `size` px (SVG user unit = 1 px at 72 dpi). */
const sized = (svg, size) =>
  svg.replace(/ width="\d+" height="\d+"/, ` width="${size}" height="${size}"`)

async function png(svg, size, out, { opaque = false } = {}) {
  mkdirSync(dirname(out), { recursive: true })
  let img = sharp(Buffer.from(sized(svg, size)))
  if (opaque) img = img.flatten({ background: "#FFFFFF" }).removeAlpha()
  await img.png({ compressionLevel: 9 }).toFile(out)
}

/** The 1024 icon's mark on a white shape (legacy launcher icons, Android 7.x). */
function legacy(shape) {
  // Material legacy keylines on a 48dp grid: square 38dp (rx 3dp), circle 44dp
  const k = shape === "round" ? 44 / 48 : 38 / 48
  const c = 512
  const bg =
    shape === "round"
      ? `<circle cx="512" cy="512" r="${(512 * k).toFixed(2)}" fill="#FFFFFF"/>`
      : `<rect x="${(c - 512 * k).toFixed(2)}" y="${(c - 512 * k).toFixed(2)}" width="${(1024 * k).toFixed(2)}" height="${(1024 * k).toFixed(2)}" rx="${((1024 * 3) / 48).toFixed(2)}" fill="#FFFFFF"/>`
  const body = paths(icon)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${bg}<g transform="translate(${c} ${c}) scale(${k.toFixed(4)}) translate(-${c} -${c})">${body}</g></svg>`
}

// Masters kept next to the sources
await png(icon, 1024, join(here, "icon.png"), { opaque: true })
await png(foreground, 1024, join(here, "icon-foreground.png"))

// iOS: one 1024 universal icon, no alpha (Xcode 14+), and the launch screen's image
await png(icon, 1024, join(ios, "AppIcon.appiconset/AppIcon-512@2x.png"), {
  opaque: true,
})
for (const name of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"])
  await png(splash, 2732, join(ios, "Splash.imageset", name), { opaque: true })

// Android launcher: legacy square + round (48dp), adaptive layers (108dp)
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
// Themed icon (Android 13+): the foreground as one silhouette; the system tints it
const monochrome = foreground.replace(/fill="#[0-9A-Fa-f]{6}"/g, 'fill="#FFFFFF"')
for (const [d, x] of Object.entries(densities)) {
  const dir = join(res, `mipmap-${d}`)
  await png(legacy("square"), 48 * x, join(dir, "ic_launcher.png"))
  await png(legacy("round"), 48 * x, join(dir, "ic_launcher_round.png"))
  await png(foreground, 108 * x, join(dir, "ic_launcher_foreground.png"))
  await png(monochrome, 108 * x, join(dir, "ic_launcher_monochrome.png"))
  // Notification small icon: white silhouette on transparent, 24dp
  await png(notification, 24 * x, join(res, `drawable-${d}`, "ic_stat_qt.png"))
}

// Android splash (the launch theme's window background before Android 12's splash API):
// the square splash cropped to each size, like the iOS launch screen's aspect fill
const splashSizes = {
  "drawable/splash.png": [480, 320],
  "drawable-port-mdpi/splash.png": [320, 480],
  "drawable-port-hdpi/splash.png": [480, 800],
  "drawable-port-xhdpi/splash.png": [720, 1280],
  "drawable-port-xxhdpi/splash.png": [960, 1600],
  "drawable-port-xxxhdpi/splash.png": [1280, 1920],
  "drawable-land-mdpi/splash.png": [480, 320],
  "drawable-land-hdpi/splash.png": [800, 480],
  "drawable-land-xhdpi/splash.png": [1280, 720],
  "drawable-land-xxhdpi/splash.png": [1600, 960],
  "drawable-land-xxxhdpi/splash.png": [1920, 1280],
}
for (const [file, [w, h]] of Object.entries(splashSizes)) {
  const out = join(res, file)
  mkdirSync(dirname(out), { recursive: true })
  await sharp(Buffer.from(sized(splash, Math.max(w, h))))
    .resize(w, h, { fit: "cover" })
    .flatten({ background: "#FFFFFF" })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(out)
}

console.log("App icons, splash screens and the notification icon are written.")
