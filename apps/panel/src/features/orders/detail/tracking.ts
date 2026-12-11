/** The shop's own parcel's tracking (F18): a carrier integration has its own and ignores it. */
export interface ShipTracking {
  carrier: string
  number: string
  url: string | null
}

/** The tracking as typed in the ship dialog. */
export interface TrackingFields {
  carrier: string
  number: string
  url: string
}

const TRACKING_NUMBER = /^[A-Za-z0-9-]{4,40}$/

/**
 * A link as staff paste it, made one the customer can open safely: no
 * scheme or `http://` becomes `https://` (every Turkish carrier's page has it).
 */
function linkOf(text: string): string {
  if (/^https:\/\//i.test(text) || text === "") {
    return text
  }
  return `https://${text.replace(/^http:\/\//i, "")}`
}

/** A web address with a host name that has a dot (`kargo.example.com`). */
const isWebLink = (link: string): boolean =>
  URL.canParse(link) && new URL(link).hostname.includes(".")

/** The typed tracking, or why it cannot go; nothing typed is no tracking. */
export function trackingOf(
  carrier: string,
  number: string,
  url: string
): { tracking: ShipTracking | undefined; problem: string | null } {
  // A number copied with spaces ("1234 5678 90") is the same number
  const [name, no, link] = [carrier.trim(), number.replace(/\s+/g, ""), linkOf(url.trim())]
  if (!name && !no && !link) {
    return { tracking: undefined, problem: null }
  }
  if (!name || name.length > 60 || !TRACKING_NUMBER.test(no)) {
    return { tracking: undefined, problem: "orders.ship.trackingInvalid" }
  }
  if (link && (link.length > 500 || !isWebLink(link))) {
    return { tracking: undefined, problem: "orders.ship.trackingUrlInvalid" }
  }
  return { tracking: { carrier: name, number: no, url: link || null }, problem: null }
}
