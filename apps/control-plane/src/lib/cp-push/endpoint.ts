/**
 * A push subscription's address, held to the browsers' push services
 * (adr/0094 Ek 2026-12-11). Copied from the shop's
 * apps/backend/src/lib/staff-push/endpoint.ts (security review B1, PR #731):
 * no shared package fits a pure helper used by two apps that never import
 * each other; a fix there is a fix here. The server posts to a
 * subscription's address, so only theirs are taken, never one a member
 * types (an address inside the platform's network would make the control
 * plane call it).
 */

/** The longest subscription address taken: the browsers' are a few hundred characters. */
export const ENDPOINT_MAX = 1024

/**
 * Chrome and Android (FCM), Firefox (Mozilla), Safari and iOS (Apple),
 * Edge (Windows Push Notification Services).
 */
const EXACT_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
])
const HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"]

// Whitespace, control characters and a backslash: parsers disagree on them
// (WHATWG drops a tab, the legacy `url.parse` web-push sends with may not)
// eslint-disable-next-line no-control-regex -- control characters are what is refused
const AMBIGUOUS = /[\s\\\u0000-\u001f\u007f]/
// The address's authority as typed: a host name of letters, digits, dots and
// hyphens, nothing else (no userinfo, no port, no `%`, no IPv6 literal)
const AUTHORITY = /^https:\/\/([a-z0-9.-]+)(?=[/?#]|$)/
const IPV4 = /^[0-9.]+$/

/**
 * The push service's https address in its one canonical form, or null.
 * Only an address the WHATWG parser gives back unchanged is taken
 * (`new URL(value).href === value`): the legacy `url.parse` web-push sends
 * with reads such an address the same way, so the host checked here is the
 * host called. Whitespace, a backslash, userinfo, a port, `%` in the host
 * and IP literals are refused outright.
 */
export function pushEndpointOf(value: string): string | null {
  if (value.length > ENDPOINT_MAX || AMBIGUOUS.test(value) || !URL.canParse(value)) {
    return null
  }
  const authority = AUTHORITY.exec(value)?.[1]
  if (!authority || IPV4.test(authority)) {
    return null
  }
  const url = new URL(value)
  if (
    url.protocol !== "https:" ||
    url.href !== value ||
    url.port !== "" ||
    url.hostname !== authority
  ) {
    return null
  }
  const host = url.hostname
  return EXACT_HOSTS.has(host) || HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
    ? url.href
    : null
}

/** The push service's host, for a log line: never the address, which is the device's token. */
export function pushServiceOf(endpoint: string): string {
  try {
    return new URL(endpoint).hostname
  } catch {
    return "unknown"
  }
}
