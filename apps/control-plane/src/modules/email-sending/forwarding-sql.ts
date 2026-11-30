import type { Context } from "@medusajs/framework/types"
import { generateEntityId } from "@medusajs/framework/utils"

/**
 * Forwarding's one-statement claims (docs/27 M6), for the module's service:
 * a received message's forward taken once, a day's counter taken under its
 * cap (review O1, D5: two at once never both pass the last slot) and a
 * code attempt taken before the code is compared (review O2: two wrong
 * codes at once never count as one).
 */

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

export const rowsOf = async <T>(context: Context, sql: string, params: unknown[]): Promise<T[]> =>
  (await (context.manager as Executor).execute(sql, params)) as T[]

export interface CounterKey {
  tenantId: string
  scope: string
  day: string
}

/** One more under `cap`: the new count, or null when the cap is reached. */
export async function takeCounter(
  context: Context,
  key: CounterKey,
  cap: number
): Promise<number | null> {
  if (cap < 1) {
    return null
  }
  const [row] = await rowsOf<{ count: number | string }>(
    context,
    `INSERT INTO email_forward_counter (id, tenant_id, scope, day, count, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, now(), now())
     ON CONFLICT (tenant_id, scope, day) WHERE deleted_at IS NULL
     DO UPDATE SET count = email_forward_counter.count + 1, updated_at = now()
       WHERE email_forward_counter.count < ?
     RETURNING count`,
    [generateEntityId(undefined, "emfwc"), key.tenantId, key.scope, key.day, cap]
  )
  return row ? Number(row.count) : null
}

/** One given back (what was taken was not used). */
export async function giveBackCounter(context: Context, key: CounterKey): Promise<void> {
  await rowsOf(
    context,
    `UPDATE email_forward_counter SET count = greatest(count - 1, 0), updated_at = now()
      WHERE tenant_id = ? AND scope = ? AND day = ? AND deleted_at IS NULL`,
    [key.tenantId, key.scope, key.day]
  )
}

export async function readCounter(context: Context, key: CounterKey): Promise<number> {
  const [row] = await rowsOf<{ count: number | string }>(
    context,
    `SELECT count FROM email_forward_counter
      WHERE tenant_id = ? AND scope = ? AND day = ? AND deleted_at IS NULL`,
    [key.tenantId, key.scope, key.day]
  )
  return Number(row?.count ?? 0)
}

/**
 * One attempt at a pending target's code, taken before it is compared: the
 * code's hash and expiry, or null when its attempts are used up (or it is
 * not this shop's pending target).
 */
export async function takeCodeAttempt(
  context: Context,
  input: { tenantId: string; targetId: string; max: number }
): Promise<{ code_hash: string | null; code_expires_at: Date | string | null } | null> {
  const [row] = await rowsOf<{ code_hash: string | null; code_expires_at: Date | string | null }>(
    context,
    `UPDATE email_forward_target SET code_attempts = code_attempts + 1, updated_at = now()
      WHERE id = ? AND tenant_id = ? AND status = 'pending' AND code_attempts < ?
        AND deleted_at IS NULL
      RETURNING code_hash, code_expires_at`,
    [input.targetId, input.tenantId, input.max]
  )
  return row ?? null
}

/** A received message's forward to one target, taken once (a repeat finds it taken: null). */
export async function claimForward(
  context: Context,
  input: { tenantId: string; inboundId: string; targetId: string; now: Date }
): Promise<string | null> {
  const [claimed] = await rowsOf<{ id: string }>(
    context,
    `INSERT INTO email_forward_message (id, tenant_id, inbound_id, target_id, day, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (inbound_id, target_id) WHERE deleted_at IS NULL DO NOTHING
     RETURNING id`,
    [
      generateEntityId(undefined, "emfwm"),
      input.tenantId,
      input.inboundId,
      input.targetId,
      input.now.toISOString().slice(0, 10),
      input.now,
      input.now,
    ]
  )
  return claimed?.id ?? null
}

export async function settleForward(
  context: Context,
  id: string,
  messageId: string | null
): Promise<void> {
  await (messageId === null
    ? rowsOf(context, `DELETE FROM email_forward_message WHERE id = ?`, [id])
    : rowsOf(
        context,
        `UPDATE email_forward_message SET ses_message_id = ?, updated_at = now() WHERE id = ?`,
        [messageId, id]
      ))
}
