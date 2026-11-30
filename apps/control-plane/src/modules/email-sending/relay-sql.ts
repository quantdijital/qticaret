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
  // A claim that died mid-send (no message id, long gone) or SES refused for
  // certain is let go first; one whose send SES left unknown never is
  await rowsOf(
    context,
    `DELETE FROM email_relay_message
      WHERE tenant_id = ? AND idempotency_key = ? AND ses_message_id IS NULL
        AND uncertain_at IS NULL AND deleted_at IS NULL
        AND (created_at < ? OR failed_at IS NOT NULL)`,
    [input.tenantId, input.key, new Date(input.now.getTime() - STALE_CLAIM_MS)]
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
  const [held] = await rowsOf<{ ses_message_id: string | null; uncertain_at: Date | null }>(
    context,
    `SELECT ses_message_id, uncertain_at FROM email_relay_message
      WHERE tenant_id = ? AND idempotency_key = ? AND deleted_at IS NULL`,
    [input.tenantId, input.key]
  )
  if (held?.ses_message_id) {
    return { kind: "sent", messageId: held.ses_message_id }
  }
  return held?.uncertain_at ? { kind: "uncertain" } : { kind: "in_flight" }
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

/** The shop's first relayed message went: its warm-up starts (once). */
export async function startWarmup(context: Context, tenantId: string, now: Date): Promise<void> {
  await rowsOf(
    context,
    `UPDATE email_sender SET warmup_started_at = ?, updated_at = now()
      WHERE tenant_id = ? AND warmup_started_at IS NULL AND deleted_at IS NULL`,
    [now, tenantId]
  )
}

export interface WarmingSender {
  id: string
  tenant_id: string
  warmup_started_at: Date
  warmup_held_at: Date | null
}

/** Senders still ramping (started after `since`) or held, the staff's own limit aside. */
export async function warmingSenders(
  context: Context,
  since: Date,
  take: number
): Promise<WarmingSender[]> {
  return rowsOf<WarmingSender>(
    context,
    `SELECT id, tenant_id, warmup_started_at, warmup_held_at FROM email_sender
      WHERE deleted_at IS NULL AND warmup_override IS NULL AND warmup_started_at IS NOT NULL
        AND (warmup_started_at > ? OR warmup_held_at IS NOT NULL)
      ORDER BY id LIMIT ?`,
    [since, take]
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
