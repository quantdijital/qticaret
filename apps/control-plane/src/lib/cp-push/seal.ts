import {
  hashPii,
  openEnvelopeText,
  parseEnvelope,
  parseKey,
  sealEnvelope,
  serializeEnvelope,
} from "@qticaret/server-kit"
import { parseEnv } from "../env"
import { masterKeyWrapper } from "../vault/keks"

/**
 * A browser's push subscription at rest (adr/0094 Ek 2026-12-11): its
 * address is the device's token, its keys open the push. Sealed with
 * envelope encryption under the control plane's master key, bound to the
 * member it belongs to (a sealed value copied to another member's row
 * opens nowhere), and found by a keyed hash of its address (`CP_HASH_KEY`).
 * Not rewrapped on a key rotation (lib/vault/rewrap.ts), like a forwarding
 * target's address: a device whose seal no longer opens is dropped at its
 * next push, and its browser registers again when the panel opens.
 */

/** A browser's push subscription, as `PushSubscription.toJSON()` gives it. */
export interface PushSubscriptionValue {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

const context = (userId: string) => ({ purpose: "cp-push-subscription", user_id: userId })

let key: Buffer | undefined
const hashKey = (): Buffer => (key ??= parseKey(parseEnv().CP_HASH_KEY, "CP_HASH_KEY"))

/** The keyed hash a subscription is found by: one row per browser. */
export const endpointHashOf = (endpoint: string): string =>
  hashPii(endpoint, hashKey(), "cp-push.endpoint")

export async function sealSubscription(
  userId: string,
  subscription: PushSubscriptionValue
): Promise<string> {
  const value = JSON.stringify({ endpoint: subscription.endpoint, keys: subscription.keys })
  return serializeEnvelope(await sealEnvelope(value, context(userId), masterKeyWrapper()))
}

/** A row's subscription; a seal that does not open (a key gone, another member's row) reads as none. */
export async function openSubscription(
  userId: string,
  sealed: string
): Promise<PushSubscriptionValue | null> {
  try {
    const value = JSON.parse(
      await openEnvelopeText(parseEnvelope(sealed), context(userId), masterKeyWrapper())
    ) as unknown
    const { endpoint, keys } = (value ?? {}) as Partial<PushSubscriptionValue>
    return typeof endpoint === "string" &&
      typeof keys?.p256dh === "string" &&
      typeof keys.auth === "string"
      ? { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
      : null
  } catch {
    return null
  }
}
