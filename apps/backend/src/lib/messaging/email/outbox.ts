import { RelayError } from "./relay"
import type { EmailTransport, OutgoingEmail } from "./transports"

/**
 * The outbox's rules (docs/27 M1, adr/0090 §3): an e-mail for the relay is
 * written first, then tried; one that fails waits 30 s, 1, 2, 4… minutes
 * (at most 6 hours) and is tried again, ten tries in all (about a day);
 * a refusal no retry can help (`RelayError.final`: not the shop's domain,
 * a suppressed recipient, an invalid message) gives it up at once. A try
 * in hand holds its row for the lease, so the inline try and the job never
 * send the same row together; the relay's own key check stops a repeat
 * from becoming a second e-mail.
 */

export const OUTBOX_MAX_ATTEMPTS = 10
export const OUTBOX_LEASE_MS = 2 * 60 * 1000
const FIRST_WAIT_MS = 30 * 1000
const LONGEST_WAIT_MS = 6 * 60 * 60 * 1000

/** The wait after the n-th failed try (n ≥ 1). */
export function backoffMs(failedTries: number): number {
  return Math.min(FIRST_WAIT_MS * 2 ** Math.max(0, failedTries - 1), LONGEST_WAIT_MS)
}

export interface OutboxRow {
  id: string
  /** Tries made before this one. */
  attempts: number
  email: OutgoingEmail
}

export interface OutboxStore {
  markSent: (id: string, messageId: string, now: Date) => Promise<void>
  markRetry: (id: string, attempts: number, nextAt: Date, error: string) => Promise<void>
  markFailed: (id: string, attempts: number, error: string, now: Date) => Promise<void>
}

export type DeliveryOutcome =
  | { kind: "sent"; messageId: string }
  | { kind: "retry"; at: Date; code: string }
  | { kind: "failed"; code: string; suppressed: boolean }

const codeOf = (error: unknown): string =>
  error instanceof RelayError ? error.code : "transport_error"

/** One try of one row: sent, to be tried again, or given up; the row says so after. */
export async function attemptDelivery(
  store: OutboxStore,
  transport: EmailTransport,
  row: OutboxRow,
  now: Date
): Promise<DeliveryOutcome> {
  const attempts = row.attempts + 1
  try {
    const { id } = await transport.send(row.email)
    await store.markSent(row.id, id, now)
    return { kind: "sent", messageId: id }
  } catch (error) {
    const code = codeOf(error)
    const final = error instanceof RelayError && error.final
    if (final || attempts >= OUTBOX_MAX_ATTEMPTS) {
      await store.markFailed(row.id, attempts, code, now)
      return {
        kind: "failed",
        code,
        suppressed: error instanceof RelayError && error.suppressed,
      }
    }
    const at = new Date(now.getTime() + backoffMs(attempts))
    await store.markRetry(row.id, attempts, at, code)
    return { kind: "retry", at, code }
  }
}
