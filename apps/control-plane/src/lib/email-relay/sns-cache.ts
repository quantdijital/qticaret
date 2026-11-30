import { isSnsUrl } from "./sns"

/**
 * The SNS hook's two in-process memories (docs/27 M1, security review):
 * the signing certificates it fetched (a failed fetch remembered briefly,
 * so a flood of messages naming a bad address does not fetch each time),
 * and the message ids it applied within SNS's hour, so a captured message
 * replayed inside that hour is answered 200 and not applied again. Both are
 * bounded; the oldest entry goes first. One control plane process serves
 * the hook; the event writes are idempotent besides, so a second process's
 * miss costs no more than a repeated write.
 */

const MAX_AGE_MS = 60 * 60 * 1000

/** Drops the oldest entries (a Map keeps insertion order) until `max` fit. */
function bound<K, V>(map: Map<K, V>, max: number): void {
  while (map.size > max) {
    const oldest = map.keys().next()
    if (oldest.done) {
      return
    }
    map.delete(oldest.value)
  }
}

export interface SeenMessages {
  /** Whether this id was applied within the window. */
  seen: (messageId: string, now: Date) => boolean
  /** The id applied now (after its events were written, so a failed one is tried again). */
  remember: (messageId: string, now: Date) => void
}

export function createSeenMessages(options: { max?: number; ttlMs?: number } = {}): SeenMessages {
  const max = options.max ?? 50_000
  const ttl = options.ttlMs ?? MAX_AGE_MS
  const until = new Map<string, number>()
  return {
    seen: (messageId, now) => {
      const expires = until.get(messageId)
      if (expires === undefined) {
        return false
      }
      if (expires <= now.getTime()) {
        until.delete(messageId)
        return false
      }
      return true
    },
    remember: (messageId, now) => {
      until.delete(messageId)
      until.set(messageId, now.getTime() + ttl)
      bound(until, max)
    },
  }
}

export interface CertificateCacheOptions {
  fetch?: typeof fetch
  now?: () => number
  /** How long a failed fetch is not tried again. */
  failureTtlMs?: number
  max?: number
}

const CERT_MAX_BYTES = 16 * 1024

/** AWS's signing certificate by its (checked) address: fetched once, a failure remembered briefly. */
export function createCertificateCache(
  options: CertificateCacheOptions = {}
): (url: string) => Promise<string> {
  const failureTtl = options.failureTtlMs ?? 5 * 60 * 1000
  const max = options.max ?? 32
  const now = options.now ?? Date.now
  const known = new Map<string, string>()
  const failed = new Map<string, number>()
  return async (url) => {
    const pem = known.get(url)
    if (pem) {
      return pem
    }
    if (!isSnsUrl(url, { pem: true })) {
      throw new Error("sns: certificate address refused")
    }
    const retryAt = failed.get(url)
    if (retryAt !== undefined && retryAt > now()) {
      throw new Error("sns: certificate unreadable (cached)")
    }
    failed.delete(url)
    try {
      const response = await (options.fetch ?? fetch)(url, {
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      })
      const text = await response.text()
      if (!response.ok || text.length > CERT_MAX_BYTES || !text.includes("BEGIN CERTIFICATE")) {
        throw new Error("sns: certificate unreadable")
      }
      known.set(url, text)
      bound(known, max)
      return text
    } catch (error) {
      failed.set(url, now() + failureTtl)
      bound(failed, max)
      throw error
    }
  }
}

/** The process's own: the hook's certificates and the messages it applied. */
export const fetchSnsCertificate = createCertificateCache()
export const snsDeliveries = createSeenMessages()
