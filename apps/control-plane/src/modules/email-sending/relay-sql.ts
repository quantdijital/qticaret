import type { Context } from "@medusajs/framework/types"
import { generateEntityId } from "@medusajs/framework/utils"
import type { EmailStream } from "@qticaret/types/control-plane"
import { rowsOf } from "./forwarding-sql"

/**
 * The relay's one-statement writes (docs/27 M1, M2), for the module's
 * service: a key's claim, an unknown send marked and later settled by
 * SES's event, and the warm-up's reads and writes.
 */

/** A message's key, as the relay finds it. */
export type MessageClaim =
  | { kind: "claimed"; id: string }
  | { kind: "sent"; messageId: string }
  | { kind: "in_flight" }
  | { kind: "uncertain" }

/** A claim older than this with no message id is a send that died: it may be taken again. */
export const STALE_CLAIM_MS = 10 * 60 * 1000

export async function claimMessage(
  context: Context,
  input: { tenantId: string; key: string; stream: EmailStream; now: Date }
): Promise<MessageClaim> {
  const day = input.now.toISOString().slice(0, 10)
  const stale = new Date(input.now.getTime() - STALE_CLAIM_MS)
  // A claim that died before its send (no message id, never handed to SES,
  // long gone) or SES refused for certain is let go first; one handed to
  // SES (`sending_at`: its fate may be unknown even unmarked) never is
  await rowsOf(
    context,
    `DELETE FROM email_relay_message
      WHERE tenant_id = ? AND idempotency_key = ? AND ses_message_id IS NULL
        AND uncertain_at IS NULL AND deleted_at IS NULL
        AND ((created_at < ? AND sending_at IS NULL) OR failed_at IS NOT NULL)`,
    [input.tenantId, input.key, stale]
  )
  const [claimed] = await rowsOf<{ id: string }>(
    context,
    `INSERT INTO email_relay_message (id, tenant_id, idempotency_key, stream, day, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, idempotency_key) WHERE deleted_at IS NULL DO NOTHING
     RETURNING id`,
    [
      generateEntityId(undefined, "emmsg"),
      input.tenantId,
      input.key,
      input.stream,
      day,
      input.now,
      input.now,
    ]
  )
  if (claimed) {
    return { kind: "claimed", id: claimed.id }
  }
  const [held] = await rowsOf<{
    ses_message_id: string | null
    uncertain_at: Date | null
    sending_at: Date | null
  }>(
    context,
    `SELECT ses_message_id, uncertain_at, sending_at FROM email_relay_message
      WHERE tenant_id = ? AND idempotency_key = ? AND deleted_at IS NULL`,
    [input.tenantId, input.key]
  )
  if (held?.ses_message_id) {
    return { kind: "sent", messageId: held.ses_message_id }
  }
  // Handed to SES long ago and never settled nor marked (the mark failed, or
  // the relay died mid-call): as unknown as a marked one
  const lost = held?.sending_at ? new Date(held.sending_at) < stale : false
  return held?.uncertain_at || lost ? { kind: "uncertain" } : { kind: "in_flight" }
}

/**
 * The claim is handed to SES now (security review DÜŞÜK-2): written before
 * the call, so a claim whose uncertain mark then fails is never let go as
 * stale and sent twice.
 */
export async function markSending(context: Context, id: string, now: Date): Promise<void> {
  await rowsOf(
    context,
    `UPDATE email_relay_message SET sending_at = ?, updated_at = now() WHERE id = ?`,
    [now, id]
  )
}

/** SES's answer never came: the claim stays, marked, never let go as stale. */
export async function markUncertain(context: Context, id: string): Promise<void> {
  await rowsOf(
    context,
    `UPDATE email_relay_message SET uncertain_at = now(), updated_at = now()
      WHERE id = ? AND ses_message_id IS NULL`,
    [id]
  )
}

/**
 * An SES event names the claim (its `relay_message` tag): SES took it. Its
 * id is kept and the mark cleared (a claim in flight is settled too, so it
 * is never retaken as stale); true when a row changed.
 */
export async function settleFromEvent(
  context: Context,
  input: { tenantId: string; claimId: string; messageId: string }
): Promise<boolean> {
  const rows = await rowsOf(
    context,
    `UPDATE email_relay_message SET ses_message_id = ?, uncertain_at = NULL, updated_at = now()
      WHERE id = ? AND tenant_id = ? AND ses_message_id IS NULL AND failed_at IS NULL
        AND deleted_at IS NULL
      RETURNING id`,
    [input.messageId, input.claimId, input.tenantId]
  )
  return rows.length > 0
}

/**
 * A marketing message SES took on the shop's ramp: its warm-up starts (the
 * first one; an order's e-mail never starts it) and the ramp's count grows.
 */
export async function noteWarmupSend(context: Context, tenantId: string, now: Date): Promise<void> {
  await rowsOf(
    context,
    `UPDATE email_sender
        SET warmup_started_at = COALESCE(warmup_started_at, ?), warmup_sent = warmup_sent + 1,
            updated_at = now()
      WHERE tenant_id = ? AND deleted_at IS NULL`,
    [now, tenantId]
  )
}

export interface WarmingSender {
  id: string
  tenant_id: string
  warmup_started_at: Date
  warmup_held_at: Date | null
}

/**
 * Senders still ramping (started after `since`, or fewer than `doneSent`
 * sent) or held, the staff's own limit aside: one page, by id after `after`.
 */
export async function warmingSenders(
  context: Context,
  input: { since: Date; doneSent: number; after: string; take: number }
): Promise<WarmingSender[]> {
  return rowsOf<WarmingSender>(
    context,
    `SELECT id, tenant_id, warmup_started_at, warmup_held_at FROM email_sender
      WHERE deleted_at IS NULL AND warmup_override IS NULL AND warmup_started_at IS NOT NULL
        AND (warmup_started_at > ? OR warmup_sent < ? OR warmup_held_at IS NOT NULL)
        AND id > ?
      ORDER BY id LIMIT ?`,
    [input.since, input.doneSent, input.after, input.take]
  )
}

export interface SendingReputation {
  sent: number
  bounces: number
  complaints: number
}

/** A shop's messages SES took and its suppressions (by reason) from `from` on. */
export async function reputationSince(
  context: Context,
  tenantId: string,
  from: Date
): Promise<SendingReputation> {
  const [row] = await rowsOf<Record<keyof SendingReputation, string | number>>(
    context,
    `SELECT
       (SELECT count(*) FROM email_relay_message
         WHERE tenant_id = ? AND created_at >= ? AND ses_message_id IS NOT NULL
           AND deleted_at IS NULL) AS sent,
       (SELECT count(*) FROM email_suppression
         WHERE tenant_id = ? AND created_at >= ? AND reason = 'bounce' AND deleted_at IS NULL) AS bounces,
       (SELECT count(*) FROM email_suppression
         WHERE tenant_id = ? AND created_at >= ? AND reason = 'complaint' AND deleted_at IS NULL) AS complaints`,
    [tenantId, from, tenantId, from, tenantId, from]
  )
  return {
    sent: Number(row?.sent ?? 0),
    bounces: Number(row?.bounces ?? 0),
    complaints: Number(row?.complaints ?? 0),
  }
}

/**
 * The ramp held (`held: true`) or let go: let go, its start moves on by the
 * time it was held, so the shop resumes at the step it stopped on.
 */
export async function holdWarmup(
  context: Context,
  input: { id: string; held: boolean; now: Date }
): Promise<void> {
  await rowsOf(
    context,
    input.held
      ? `UPDATE email_sender SET warmup_held_at = ?, updated_at = now()
          WHERE id = ? AND warmup_held_at IS NULL`
      : `UPDATE email_sender
            SET warmup_started_at = warmup_started_at + (CAST(? AS timestamptz) - warmup_held_at),
                warmup_held_at = NULL, updated_at = now()
          WHERE id = ? AND warmup_held_at IS NOT NULL`,
    [input.now, input.id]
  )
}
