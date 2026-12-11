/**
 * The browser's side of staff push (adr/0094 Ek 2026-12-11; the shop
 * panel's apps/panel/src/features/push/browser.ts): whether this browser
 * can get one, the panel's service worker (public/sw.js) and this
 * browser's subscription. Push needs a service worker, the Push API and
 * notifications; an iPhone gives them only to a panel added to its home
 * screen (iOS 16.4+), so there the setting asks for that first.
 */

export type PushSupport = "ok" | "unsupported" | "ios-install"

const SW_URL = "/sw.js"
const SCOPE = "/"

/** An iPhone or iPad, an iPad in desktop mode (it says Mac) known by its touch points. */
export function isIos(
  agent = navigator.userAgent,
  touchPoints = navigator.maxTouchPoints
): boolean {
  return /iPhone|iPad|iPod/.test(agent) || (agent.includes("Macintosh") && touchPoints > 1)
}

/** A phone: an iPhone, or an Android phone (a tablet says no "Mobile"). */
export function isPhone(agent = navigator.userAgent): boolean {
  return /iPhone|iPod/.test(agent) || (agent.includes("Android") && agent.includes("Mobile"))
}

/** The panel opened from the home screen, not in a browser tab. */
export function isStandalone(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return (
    standalone ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches)
  )
}

/** Whether this browser can get staff push here, or what it needs first. */
export function pushSupport(): PushSupport {
  if (isIos() && !isStandalone()) {
    return "ios-install"
  }
  const able = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
  return able ? "ok" : "unsupported"
}

/** The notification permission as it stands; "default" while never asked. */
export function notificationPermission(): NotificationPermission {
  return "Notification" in window ? Notification.permission : "default"
}

/**
 * Registers the panel's service worker; at boot in a production build, so
 * a tapped notification opens its page even before the setting is opened.
 * Never fails the panel: without one, push stays off.
 */
export async function registerPanelWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) {
    return null
  }
  try {
    return await navigator.serviceWorker.register(SW_URL, { scope: SCOPE, updateViaCache: "none" })
  } catch {
    return null
  }
}

/** The worker's registration, made now if missing (a developer's machine), once it is active. */
async function activeRegistration(): Promise<ServiceWorkerRegistration> {
  const found = await navigator.serviceWorker.getRegistration(SCOPE)
  if (!found) {
    await navigator.serviceWorker.register(SW_URL, { scope: SCOPE, updateViaCache: "none" })
  }
  return navigator.serviceWorker.ready
}

/** This browser's subscription, or null (none, or no push here). */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return null
  }
  const registration = await navigator.serviceWorker.getRegistration(SCOPE)
  return (await registration?.pushManager.getSubscription()) ?? null
}

/** A URL-safe base64 key (the server's VAPID public key) as the bytes `subscribe` takes. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.padEnd(value.length + ((4 - (value.length % 4)) % 4), "=")
  const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"))
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let at = 0; at < binary.length; at++) {
    bytes[at] = binary.charCodeAt(at)
  }
  return bytes
}

const sameKey = (held: ArrayBuffer | null | undefined, wanted: Uint8Array): boolean => {
  if (held?.byteLength !== wanted.byteLength) {
    return false
  }
  const bytes = new Uint8Array(held)
  return bytes.every((byte, at) => byte === wanted[at])
}

/**
 * Subscribes this browser with the server's key; one made with another
 * key (the server's pair changed) is dropped first. The permission must
 * already be granted (asked on the member's click).
 */
export async function subscribeBrowser(publicKey: string): Promise<PushSubscription> {
  const registration = await activeRegistration()
  const key = base64UrlToBytes(publicKey)
  const held = await registration.pushManager.getSubscription()
  if (held) {
    if (sameKey(held.options.applicationServerKey, key)) {
      return held
    }
    await held.unsubscribe()
  }
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
}

/** A subscription as the server takes it: `toJSON()`'s endpoint and keys, as they are. */
export function subscriptionBody(subscription: PushSubscription) {
  const json = subscription.toJSON()
  return {
    endpoint: json.endpoint ?? subscription.endpoint,
    expirationTime: json.expirationTime ?? null,
    keys: { p256dh: json.keys?.["p256dh"] ?? "", auth: json.keys?.["auth"] ?? "" },
  }
}

/** Drops this browser's subscription, if any; never throws. */
export async function unsubscribeBrowser(): Promise<void> {
  try {
    await (await currentSubscription())?.unsubscribe()
  } catch {
    // The push service forgets it anyway once the server's sends fail
  }
}
