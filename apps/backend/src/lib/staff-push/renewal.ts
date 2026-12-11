/** A device row as the renewal reads it: whose it is. */
export interface DeviceOwner {
  id: string
  user_id: string
}

/**
 * What a renewed subscription (the service worker's
 * `pushsubscriptionchange`, naming the old address) does (security review,
 * PR #734): the session's cookie alone never says whose the device is, so
 * the old subscription's row does.
 *
 * - `refuse`: the old one is another member's; or there is none, and the
 *   new one is not already the caller's; or the new one is another's.
 * - `renew`: the new one is already the caller's (registered again as it
 *   is; the old one, if a separate row of theirs, dropped).
 * - `replace`: the old one is the caller's and the new one is no one's:
 *   the old row takes the new subscription.
 */
export type Renewal = "refuse" | "renew" | "replace"

export function renewalOf(
  userId: string,
  old: DeviceOwner | null,
  fresh: DeviceOwner | null
): Renewal {
  if (old && old.user_id !== userId) {
    return "refuse"
  }
  if (fresh) {
    return fresh.user_id === userId ? "renew" : "refuse"
  }
  return old ? "replace" : "refuse"
}
