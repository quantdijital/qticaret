import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import type { EmailStream } from "@qticaret/types/control-plane"
import { EmailRelayMessage } from "./models/email-relay-message"
import { EmailSender } from "./models/email-sender"
import { EmailSuppression } from "./models/email-suppression"
import {
  EmailForwardMessage,
  EmailForwardRoute,
  EmailForwardTarget,
  EmailForwarding,
} from "./models/email-forwarding"

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

const rowsOf = async <T>(context: Context, sql: string, params: unknown[]): Promise<T[]> =>
  (await (context.manager as Executor).execute(sql, params)) as T[]

/** A message's key, as the relay finds it. */
export type MessageClaim =
  { kind: "claimed"; id: string } | { kind: "sent"; messageId: string } | { kind: "in_flight" }

/** A claim older than this with no message id is a send that died: it may be taken again. */
export const STALE_CLAIM_MS = 10 * 60 * 1000

/**
 * The e-mail relay's records (adr/0090 §2, §3; docs/27 M1): each shop's SES
 * sender, its suppressed addresses (hashes) and the messages it sent (ids
 * only). The relay's claim on a key is one statement, so two sends of the
 * same key never both reach SES.
 */
class EmailSendingModuleService extends MedusaService({
  EmailSender,
  EmailSuppression,
  EmailRelayMessage,
  EmailForwarding,
  EmailForwardTarget,
  EmailForwardRoute,
  EmailForwardMessage,
}) {
  /** Takes the key for one send, or says it was sent (its id) or is being sent. */
  @InjectManager()
  async claimMessage(
    input: { tenantId: string; key: string; stream: EmailStream; now: Date },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<MessageClaim> {
    const day = input.now.toISOString().slice(0, 10)
    // A claim that died mid-send (no message id, long gone) is let go first
    await rowsOf(
      sharedContext,
      `DELETE FROM email_relay_message
        WHERE tenant_id = ? AND idempotency_key = ? AND ses_message_id IS NULL
          AND deleted_at IS NULL AND created_at < ?`,
      [input.tenantId, input.key, new Date(input.now.getTime() - STALE_CLAIM_MS)]
    )
    const [claimed] = await rowsOf<{ id: string }>(
      sharedContext,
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
    const [held] = await rowsOf<{ ses_message_id: string | null }>(
      sharedContext,
      `SELECT ses_message_id FROM email_relay_message
        WHERE tenant_id = ? AND idempotency_key = ? AND deleted_at IS NULL`,
      [input.tenantId, input.key]
    )
    return held?.ses_message_id
      ? { kind: "sent", messageId: held.ses_message_id }
      : { kind: "in_flight" }
  }

  /** The send went out: its SES id kept. */
  @InjectManager()
  async settleMessage(
    id: string,
    messageId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await rowsOf(
      sharedContext,
      `UPDATE email_relay_message SET ses_message_id = ?, updated_at = now() WHERE id = ?`,
      [messageId, id]
    )
  }

  /** The send failed: the claim goes, so the shop's retry may take the key again. */
  @InjectManager()
  async releaseMessage(id: string, @MedusaContext() sharedContext: Context = {}): Promise<void> {
    await rowsOf(sharedContext, `DELETE FROM email_relay_message WHERE id = ?`, [id])
  }

  /** The shop's messages taken on a UTC day (claims included). */
  @InjectManager()
  async countDay(
    tenantId: string,
    day: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    const [row] = await rowsOf<{ count: string | number }>(
      sharedContext,
      `SELECT count(*) AS count FROM email_relay_message
        WHERE tenant_id = ? AND day = ? AND deleted_at IS NULL`,
      [tenantId, day]
    )
    return Number(row?.count ?? 0)
  }

  /** The shop's messages of one stream from a UTC day on (docs/27 M2: the month's fair use). */
  @InjectManager()
  async countStreamSince(
    tenantId: string,
    stream: EmailStream,
    fromDay: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    const [row] = await rowsOf<{ count: string | number }>(
      sharedContext,
      `SELECT count(*) AS count FROM email_relay_message
        WHERE tenant_id = ? AND stream = ? AND day >= ? AND deleted_at IS NULL`,
      [tenantId, stream, fromDay]
    )
    return Number(row?.count ?? 0)
  }

  /** The shops past `limit` messages of one stream from a UTC day on, most first (at most `take`). */
  @InjectManager()
  async shopsPastStreamSince(
    input: { stream: EmailStream; fromDay: string; limit: number; take: number },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ tenantId: string; count: number }[]> {
    const rows = await rowsOf<{ tenant_id: string; count: string | number }>(
      sharedContext,
      `SELECT tenant_id, count(*) AS count FROM email_relay_message
        WHERE stream = ? AND day >= ? AND deleted_at IS NULL
        GROUP BY tenant_id HAVING count(*) > ? ORDER BY count(*) DESC, tenant_id LIMIT ?`,
      [input.stream, input.fromDay, input.limit, input.take]
    )
    return rows.map((row) => ({ tenantId: row.tenant_id, count: Number(row.count) }))
  }

  /** Suppresses an address (its hash) for one shop; once is enough. */
  @InjectManager()
  async suppress(
    input: { tenantId: string; addressHash: string; reason: "bounce" | "complaint" },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await rowsOf(
      sharedContext,
      `INSERT INTO email_suppression (id, tenant_id, address_hash, reason, created_at, updated_at)
       VALUES (?, ?, ?, ?, now(), now())
       ON CONFLICT (tenant_id, address_hash) WHERE deleted_at IS NULL DO NOTHING`,
      [generateEntityId(undefined, "emsup"), input.tenantId, input.addressHash, input.reason]
    )
  }

  @InjectManager()
  async isSuppressed(
    tenantId: string,
    addressHash: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const rows = await rowsOf(
      sharedContext,
      `SELECT 1 FROM email_suppression
        WHERE tenant_id = ? AND address_hash = ? AND deleted_at IS NULL LIMIT 1`,
      [tenantId, addressHash]
    )
    return rows.length > 0
  }

  /** Messages' rows older than `before` go (the day's cap reads today's only). */
  @InjectManager()
  async pruneMessages(before: Date, @MedusaContext() sharedContext: Context = {}): Promise<number> {
    const rows = await rowsOf(
      sharedContext,
      `DELETE FROM email_relay_message WHERE created_at < ? RETURNING id`,
      [before]
    )
    const forwarded = await rowsOf(
      sharedContext,
      `DELETE FROM email_forward_message WHERE created_at < ? RETURNING id`,
      [before]
    )
    return rows.length + forwarded.length
  }

  /**
   * docs/27 M6: one received message's forward to one target, taken once
   * (a repeated SNS notification finds it taken: null). Counted in the day.
   */
  @InjectManager()
  async claimForward(
    input: { tenantId: string; inboundId: string; targetId: string; now: Date },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string | null> {
    const [claimed] = await rowsOf<{ id: string }>(
      sharedContext,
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

  /** The forward went out (its SES id), or failed (null: the claim goes, a retry may take it). */
  @InjectManager()
  async settleForward(
    id: string,
    messageId: string | null,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await (messageId === null
      ? rowsOf(sharedContext, `DELETE FROM email_forward_message WHERE id = ?`, [id])
      : rowsOf(
          sharedContext,
          `UPDATE email_forward_message SET ses_message_id = ?, updated_at = now() WHERE id = ?`,
          [messageId, id]
        ))
  }

  /** The shop's forwards taken on a UTC day (claims included). */
  @InjectManager()
  async countForwardDay(
    tenantId: string,
    day: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<number> {
    const [row] = await rowsOf<{ count: string | number }>(
      sharedContext,
      `SELECT count(*) AS count FROM email_forward_message
        WHERE tenant_id = ? AND day = ? AND deleted_at IS NULL`,
      [tenantId, day]
    )
    return Number(row?.count ?? 0)
  }
}

export default EmailSendingModuleService
