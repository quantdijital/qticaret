import { isHttpsUrl } from "../security/https-url"

/** The longest subscription address taken: the browsers' are a few hundred characters. */
export const ENDPOINT_MAX = 1024

/**
 * The browsers' push services (adr/0094 §6): the server posts to a
 * subscription's address, so only theirs are taken, never one a member
 * types (an address inside the shop's network would make the server call
 * it). Chrome and Android (FCM), Firefox (Mozilla), Safari and iOS (Apple),
 * Edge (Windows Push Notification Services).
 */
const EXACT_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
])
const HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"]

/** Whether `value` is a push service's https address, on its default port. */
export function isPushEndpoint(value: string): boolean {
  if (value.length > ENDPOINT_MAX || !isHttpsUrl(value)) {
    return false
  }
  const url = new URL(value)
  if (url.port !== "") {
    return false
  }
  const host = url.hostname.toLowerCase()
  return EXACT_HOSTS.has(host) || HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
}

/** The push service's host, for a log line: never the address, which is the device's token. */
export function pushServiceOf(endpoint: string): string {
  try {
    return new URL(endpoint).hostname
  } catch {
    return "unknown"
  }
}
