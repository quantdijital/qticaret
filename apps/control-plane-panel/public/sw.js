/* eslint-disable */
/**
 * The control plane panel's service worker (adr/0094 Ek 2026-12-11): staff
 * push only, a copy of the shop panel's (apps/panel/public/sw.js) with
 * this panel's paths. It shows a push the control plane sends
 * (`{ title, body, url, tag }`, a shop's name and number only:
 * lib/cp-push/payload.ts), opens the page it names when tapped, and tells
 * an open panel to read its counts again. No fetch handler and no cache:
 * a panel installed on a phone never runs an old build. Kept small and
 * plain on purpose (no build step).
 */

const ICON = "/icons/icon-192.png"
const BADGE = "/icons/badge-96.png"
const FALLBACK_URL = "/"
const DEVICES = "/admin/cp/me/push-devices"

self.addEventListener("install", () => {
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

/**
 * A path of this panel, or its start page: never another site. A path
 * starting `//` (`https://<panel>//evil.com`, `/.//evil.com`) reads as
 * another host once used alone, and a backslash is read as a slash, so
 * neither is taken (the shop panel's security review, PR #734).
 */
function panelPath(value) {
  try {
    const url = new URL(typeof value === "string" ? value : FALLBACK_URL, self.location.origin)
    const path = url.pathname + url.search + url.hash
    return url.origin === self.location.origin &&
      !url.pathname.startsWith("//") &&
      !path.includes("\\")
      ? path
      : FALLBACK_URL
  } catch {
    return FALLBACK_URL
  }
}

/** The panel's page as a full address of this origin: what a new window opens. */
function panelHref(path) {
  return new URL(panelPath(path), self.location.origin).href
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
      // An open panel reads its counts now, not at its next minute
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
        // The panel moves there itself (no reload), and reads its counts
        await open.focus()
        open.postMessage({ type: "qt-push:open", url })
        return
      }
      await self.clients.openWindow(panelHref(url))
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

async function saveRenewal(fresh, oldEndpoint) {
  await fetch(DEVICES, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      subscription: fresh.toJSON(),
      old_endpoint: oldEndpoint,
      label: deviceLabel(self.navigator.userAgent, self.navigator.maxTouchPoints || 0),
    }),
  })
}

/**
 * The push service renewed or dropped the subscription: subscribe again
 * and save it in the old one's place (best effort). The old address goes
 * with it, and the control plane takes the new one only for the member
 * the old one was saved for (workflows/cp-push/renewal.ts): whoever is
 * signed in here now never gets another member's device. Without the old
 * address the browser's new subscription is sent with `old_endpoint:
 * null`, which the server takes only when that subscription is already
 * the caller's; with neither, nothing is subscribed or sent (the panel
 * renews on its next start for the member it was turned on for, or the
 * setting offers it again).
 */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const old = event.oldSubscription
        if (!old || typeof old.endpoint !== "string" || !old.endpoint) {
          if (event.newSubscription) {
            await saveRenewal(event.newSubscription, null)
          }
          return
        }
        const key = (old.options && old.options.applicationServerKey) || (await serverKey())
        if (!key) {
          return
        }
        const fresh =
          event.newSubscription ||
          (await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          }))
        await saveRenewal(fresh, old.endpoint)
      } catch {
        // The setting shows this device off; turning it on again subscribes anew
      }
    })()
  )
})
