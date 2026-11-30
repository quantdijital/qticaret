import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  MedusaContext,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import { parseKey } from "@qticaret/server-kit"
import { logger } from "../../lib/logging"
import { OUTBOX_LEASE_MS } from "../../lib/messaging/email/outbox"
import type { OutboxRow, OutboxStore } from "../../lib/messaging/email/outbox"
import type { OutgoingEmail } from "../../lib/messaging/email/transports"
import { EmailOutbox } from "./models/email-outbox"
import { DECRYPT_FAILED, openRows, sealPayload } from "./payload"
import type { SealedRow } from "./payload"

export interface EmailOutboxOptions {
  encryptionKey: string
}

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

const rowsOf = async <T>(context: Context, sql: string, params: unknown[]): Promise<T[]> =>
  (await (context.manager as Executor).execute(sql, params)) as T[]

export type Enqueued =
  | { created: true; id: string }
  | { created: false; id: string; status: "pending" | "sent" | "failed"; messageId: string | null }

/**
 * The e-mail outbox (docs/27 M1): rows written and claimed with single
 * statements (a claim skips rows another process holds), the message
 * encrypted while it waits and wiped once it is settled.
 */
class EmailOutboxModuleService extends MedusaService({ EmailOutbox }) implements OutboxStore {
  private readonly key: Buffer

  constructor(container: Record<string, unknown>, options: EmailOutboxOptions) {
    // eslint-disable-next-line prefer-rest-params -- MedusaService needs every constructor argument
    super(...arguments)
    this.key = parseKey(options.encryptionKey, "email-outbox encryptionKey")
  }

  /** Writes an e-mail once per key, held for the caller's own first try (the lease). */
  @InjectManager()
  async enqueue(
    input: { key: string; email: OutgoingEmail; now: Date },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Enqueued> {
    const [created] = await rowsOf<{ id: string }>(
      sharedContext,
      `INSERT INTO email_outbox (id, idempotency_key, stream, status, payload_encrypted, attempts, next_attempt_at, created_at, updated_at)
       VALUES (?, ?, ?, 'pending', ?, 0, ?, ?, ?)
       ON CONFLICT (idempotency_key) WHERE deleted_at IS NULL DO NOTHING
       RETURNING id`,
      [
        generateEntityId(undefined, "emout"),
        input.key,
        input.email.stream ?? "marketing",
        sealPayload(input.email, this.key),
        new Date(input.now.getTime() + OUTBOX_LEASE_MS),
        input.now,
        input.now,
      ]
    )
    if (created) {
      return { created: true, id: created.id }
    }
    const [held] = await rowsOf<{
      id: string
      status: "pending" | "sent" | "failed"
      message_id: string | null
    }>(
      sharedContext,
      `SELECT id, status, message_id FROM email_outbox WHERE idempotency_key = ? AND deleted_at IS NULL`,
      [input.key]
    )
    if (!held) {
      throw new Error("email outbox: row vanished")
    }
    return { created: false, id: held.id, status: held.status, messageId: held.message_id }
  }

  /** Takes up to `limit` rows due now, each held for the lease; their messages decrypted. */
  @InjectManager()
  async claimDue(
    now: Date,
    limit: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<OutboxRow[]> {
    const rows = await rowsOf<SealedRow>(
      sharedContext,
      `UPDATE email_outbox SET next_attempt_at = ?, updated_at = ?
        WHERE id IN (
          SELECT id FROM email_outbox
           WHERE status = 'pending' AND next_attempt_at <= ? AND deleted_at IS NULL
           ORDER BY next_attempt_at LIMIT ? FOR UPDATE SKIP LOCKED)
       RETURNING id, attempts, payload_encrypted, created_at`,
      [new Date(now.getTime() + OUTBOX_LEASE_MS), now, now, limit]
    )
    const { opened, broken } = openRows(rows, this.key)
    await this.giveUpBroken(broken, now, sharedContext)
    return opened
  }

  /** The row's message, for the caller's first try; null once settled (or given up unopened). */
  @InjectManager()
  async rowOf(id: string, @MedusaContext() sharedContext: Context = {}): Promise<OutboxRow | null> {
    const rows = await rowsOf<SealedRow>(
      sharedContext,
      `SELECT id, attempts, payload_encrypted, created_at FROM email_outbox WHERE id = ? AND status = 'pending'`,
      [id]
    )
    const { opened, broken } = openRows(rows, this.key)
    await this.giveUpBroken(broken, new Date(), sharedContext)
    return opened[0] ?? null
  }

  /** Review: a row whose message will not open is failed (`decrypt_failed`), never retried; its id alone is logged. */
  private async giveUpBroken(
    broken: readonly SealedRow[],
    now: Date,
    sharedContext: Context
  ): Promise<void> {
    for (const row of broken) {
      await this.markFailed(row.id, row.attempts, DECRYPT_FAILED, now, sharedContext)
      logger.error({ event: "email_outbox.decrypt_failed", outboxId: row.id })
    }
  }

  @InjectManager()
  async markSent(
    id: string,
    messageId: string,
    now: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await rowsOf(
      sharedContext,
      `UPDATE email_outbox SET status = 'sent', message_id = ?, payload_encrypted = NULL,
              attempts = attempts + 1, last_error = NULL, settled_at = ?, updated_at = ? WHERE id = ?`,
      [messageId, now, now, id]
    )
  }

  @InjectManager()
  async markRetry(
    id: string,
    attempts: number,
    nextAt: Date,
    error: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await rowsOf(
      sharedContext,
      `UPDATE email_outbox SET attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = now()
        WHERE id = ? AND status = 'pending'`,
      [attempts, nextAt, error.slice(0, 100), id]
    )
  }

  @InjectManager()
  async markFailed(
    id: string,
    attempts: number,
    error: string,
    now: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<void> {
    await rowsOf(
      sharedContext,
      `UPDATE email_outbox SET status = 'failed', attempts = ?, last_error = ?, payload_encrypted = NULL,
              settled_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'`,
      [attempts, error.slice(0, 100), now, now, id]
    )
  }

  /** Settled rows older than `before` go; returns how many. */
  @InjectManager()
  async prune(before: Date, @MedusaContext() sharedContext: Context = {}): Promise<number> {
    const rows = await rowsOf(
      sharedContext,
      `DELETE FROM email_outbox WHERE status <> 'pending' AND settled_at < ? RETURNING id`,
      [before]
    )
    return rows.length
  }
}

export default EmailOutboxModuleService
