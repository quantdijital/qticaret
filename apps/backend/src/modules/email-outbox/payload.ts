import { decryptPii, encryptPii } from "@qticaret/server-kit"
import type { OutboxRow } from "../../lib/messaging/email/outbox"
import type { OutgoingEmail } from "../../lib/messaging/email/transports"

/**
 * An outbox row's message, sealed while it waits (`PII_ENCRYPTION_KEY`,
 * docs/27 M1). One that cannot be opened (a rotated key, a damaged row)
 * is not thrown up: it would stop every batch behind it for good. The
 * caller gives that row up (`decrypt_failed`) and goes on.
 */

const CONTEXT = "email-outbox.payload"

/** Why a row was given up without a try: its message could not be opened. */
export const DECRYPT_FAILED = "decrypt_failed"

export const sealPayload = (email: OutgoingEmail, key: Buffer): string =>
  encryptPii(JSON.stringify(email), key, CONTEXT)

/** The message, or null when it cannot be decrypted or read. */
export function openPayload(sealed: string, key: Buffer): OutgoingEmail | null {
  try {
    const email = JSON.parse(decryptPii(sealed, key, CONTEXT)) as unknown
    return email !== null && typeof email === "object" ? (email as OutgoingEmail) : null
  } catch {
    return null
  }
}

export interface SealedRow {
  id: string
  attempts: number
  payload_encrypted: string | null
  /** When the row was written: a row waiting on used-up days is given up at 30 days. */
  created_at?: Date | string | null
}

/** The rows opened, and the ids of those that would not open (a settled row, no payload, is neither). */
export function openRows(
  rows: readonly SealedRow[],
  key: Buffer
): { opened: OutboxRow[]; broken: SealedRow[] } {
  const opened: OutboxRow[] = []
  const broken: SealedRow[] = []
  for (const row of rows) {
    if (!row.payload_encrypted) {
      continue
    }
    const email = openPayload(row.payload_encrypted, key)
    if (email) {
      opened.push({
        id: row.id,
        attempts: row.attempts,
        email,
        ...(row.created_at ? { createdAt: new Date(row.created_at) } : {}),
      })
    } else {
      broken.push(row)
    }
  }
  return { opened, broken }
}
