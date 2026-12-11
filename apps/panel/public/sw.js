/* eslint-disable */
/**
 * The shop panel's service worker (adr/0094 §2): staff push only. It
 * shows a push the shop's server sends (`{ title, body, url, tag }`, no
 * customer's data: lib/staff-push/payload.ts), opens the page it names
 * when tapped, and tells an open panel to read its bell again. No fetch
 * handler and no cache: a panel installed on a phone never runs an old
 * build. Kept small and plain on purpose (no build step).
 */

const ICON = "/icons/icon-192.png"
const BADGE = "/icons/badge-96.png"
const FALLBACK_URL = "/notifications"
const DEVICES = "/admin/staff/me/push-devices"

self.addEventListener("install", () => {
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

/** A path of this panel, or the alerts page: never another site. */
function panelPath(value) {
  try {
    const url = new URL(typeof value === "string" ? value : FALLBACK_URL, self.location.origin)
    return url.origin === self.location.origin ? url.pathname + url.search + url.hash : FALLBACK_URL
  } catch {
    return FALLBACK_URL
  }
}

function payloadOf(event) {
  try {
    const data = event.data ? event.data.json() : {}
    return data && typeof data === "object" ? data : {}
  } catch {
    return {}
  }
}

async function windows() {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true })
}

self.addEventListener("push", (event) => {
  const data = payloadOf(event)
  const title = typeof data.title === "string" && data.title ? data.title : "Yeni bildirim"
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, {
        body: typeof data.body === "string" ? data.body : "",
        icon: ICON,
        badge: BADGE,
        tag: typeof data.tag === "string" && data.tag ? data.tag : undefined,
        data: { url: panelPath(data.url) },
      })
      // An open panel reads its bell now, not at its next minute
      for (const client of await windows()) {
        client.postMessage({ type: "qt-push:alert" })
      }
    })()
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const url = panelPath(event.notification.data && event.notification.data.url)
  event.waitUntil(
    (async () => {
      const [open] = await windows()
      if (open) {
        // The panel moves there itself (no reload), and reads its bell
        await open.focus()
        open.postMessage({ type: "qt-push:open", url })
        return
      }
      await self.clients.openWindow(url)
    })()
  )
})

/** The server's key for a new subscription, when the old one does not carry it. */
async function serverKey() {
  const response = await fetch(DEVICES, { credentials: "same-origin" })
  if (!response.ok) {
    return null
  }
  const body = await response.json()
  if (!body || !body.enabled || typeof body.public_key !== "string") {
    return null
  }
  const base64 = (body.public_key + "=".repeat((4 - (body.public_key.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/")
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

// The same lists as src/features/push/device-label.ts, in the same order
const BROWSERS = [
  [/Edg(?:e|A|iOS)?\//, "Edge"],
  [/OPR\//, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/YaBrowser\//, "Yandex"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
]
const SYSTEMS = [
  [/iPhone|iPod/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Mac OS X|Macintosh/, "Mac"],
  [/Linux/, "Linux"],
]

/** A short name for the device list, as the panel words it: "iPhone · Safari". */
function deviceLabel(agent, touchPoints) {
  const named = SYSTEMS.find(([pattern]) => pattern.test(agent))
  const system = named ? (named[1] === "Mac" && touchPoints > 1 ? "iPad" : named[1]) : "Cihaz"
  const browser = BROWSERS.find(([pattern]) => pattern.test(agent))
  return system + " · " + (browser ? browser[1] : "Tarayıcı")
}

/**
 * The push service renewed or dropped the subscription: subscribe again
 * and save it for the member signed in here (best effort; without a
 * session the server refuses, and the setting offers it again).
 */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const old = event.oldSubscription
        const key = (old && old.options && old.options.applicationServerKey) || (await serverKey())
        if (!key) {
          return
        }
        const fresh =
          event.newSubscription ||
          (await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          }))
        await fetch(DEVICES, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            subscription: fresh.toJSON(),
            label: deviceLabel(self.navigator.userAgent, self.navigator.maxTouchPoints || 0),
          }),
        })
      } catch {
        // The setting shows this device off; turning it on again subscribes anew
      }
    })()
  )
})
