import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"

/**
 * The one-step sign-in's handoff statements (adr/0094 Ek 2026-12-11b),
 * apart from the service so it stays small. A take is one conditional
 * statement: of two redemptions of the same handoff only one gets its row.
 */

/** What a handoff's `mfa_challenge` holds: the challenge's id and methods, nothing secret. */
export interface HandoffChallenge {
  id: string
  methods: string[]
}

/** A redeemed handoff: who it signs in, the challenge it carries, when it was made. */
export interface TakenHandoff {
  id: string
  user_id: string
  auth_identity_id: string
  mfa_challenge: HandoffChallenge | null
  created_at: Date
}

interface HandoffRow {
  id: string
  user_id: string
  auth_identity_id: string
  mfa_challenge: unknown
  created_at: Date | string
}

const challengeOf = (value: unknown): HandoffChallenge | null => {
  const parsed: unknown = typeof value === "string" ? JSON.parse(value) : value
  if (typeof parsed !== "object" || parsed === null) {
    return null
  }
  const { id, methods } = parsed as { id?: unknown; methods?: unknown }
  return typeof id === "string" && Array.isArray(methods)
    ? { id, methods: methods.filter((method): method is string => typeof method === "string") }
    : null
}

/** Marks the handoff used and answers its row; null when unknown, used, expired or deleted. */
export async function takeHandoffRow(
  manager: EntityManager,
  input: { hash: string; now: Date }
): Promise<TakenHandoff | null> {
  const taken: HandoffRow[] = await manager.execute(
    `UPDATE staff_app_handoff
     SET used_at = ?, updated_at = ?
     WHERE handoff_hash = ? AND used_at IS NULL AND expires_at > ? AND deleted_at IS NULL
     RETURNING id, user_id, auth_identity_id, mfa_challenge, created_at`,
    [input.now, input.now, input.hash, input.now]
  )
  const [row] = taken
  return row
    ? {
        id: row.id,
        user_id: row.user_id,
        auth_identity_id: row.auth_identity_id,
        mfa_challenge: challengeOf(row.mfa_challenge),
        created_at: new Date(row.created_at),
      }
    : null
}

/** Deletes handoffs that expired before `before`, used or not. Returns how many. */
export async function purgeHandoffRows(manager: EntityManager, before: Date): Promise<number> {
  const gone: unknown[] = await manager.execute(
    `DELETE FROM staff_app_handoff WHERE expires_at < ? RETURNING id`,
    [before]
  )
  return gone.length
}
