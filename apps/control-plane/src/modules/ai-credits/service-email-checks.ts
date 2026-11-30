import type { Context } from "@medusajs/framework/types"
import { InjectManager, InjectTransactionManager, MedusaContext } from "@medusajs/framework/utils"
import type { EmailCreditBucket } from "./models/email-credit"
import { rowsOf } from "./sql"
import type { Executor } from "./sql"
import { EmailCredits } from "./service-email"

/** A charge still taken whose relay claim SES refused for certain (marked failed). */
export interface EmailFailedCharge {
  id: string
  tenant_id: string
  message_key: string
}

/** A shop's charges still taken whose message may have gone (never given back here). */
export interface EmailUnsettled {
  tenant_id: string
  count: number
}

/** A marketing message SES took whose credit is not taken. */
export interface EmailUnbilled {
  id: string
  tenant_id: string
  idempotency_key: string
}

/** A shop's e-mail wallet whose balances do not follow from its rows. */
export interface EmailWalletMismatch {
  tenant_id: string
  wallet: { plan: number; purchased: number }
  expected: { plan: number; purchased: number }
}

export interface EmailCheckWindow {
  /** Rows older than this are past the relay's keeping (its rows are pruned). */
  from: Date
  /** A claim still in flight before this is past its time. */
  staleBefore: Date
}

/**
 * The e-mail credits' daily reconcile (docs/27 M2), the charges against
 * the relay's records (`email_relay_message`, the email-sending module's
 * table, read in the same database as billing reads `tenant`). Reads are
 * one statement each, page by page past the last id; the one change, a
 * credit given back, is conditional on the claim still marked failed
 * inside the wallet's lock, so a shop's retry that took the key again
 * (and found its credit taken) is never paid twice.
 */
export class EmailCreditChecks extends EmailCredits {
  /**
   * Charges still taken whose claim SES refused for certain (marked
   * failed): the only ones given back. Read from the claims' partial
   * `failed_at` index, page by page past the last charge id.
   */
  @InjectManager()
  async emailFailedCharges(
    from: Date,
    take: number,
    after: string | null,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<EmailFailedCharge[]> {
    return await rowsOf<EmailFailedCharge>(
      sharedContext.manager as Executor,
      `SELECT c.id, c.tenant_id, c.message_key
         FROM email_relay_message m
         JOIN email_credit_charge c
           ON c.tenant_id = m.tenant_id AND c.message_key = m.idempotency_key
          AND c.status = 'charged' AND c.deleted_at IS NULL
        WHERE m.failed_at IS NOT NULL AND m.ses_message_id IS NULL AND m.deleted_at IS NULL
          AND c.updated_at >= ? AND c.id > ?
        ORDER BY c.id
        LIMIT ?`,
      [from, after ?? "", take]
    )
  }

  /**
   * Charges still taken whose message may have gone (claim missing, or in
   * flight past its time: a timeout, a 5xx, a crash mid-send), counted per
   * shop: never given back, so never listed.
   */
  @InjectManager()
  async emailUnsettledCounts(
    window: EmailCheckWindow,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<EmailUnsettled[]> {
    return await rowsOf<EmailUnsettled>(
      sharedContext.manager as Executor,
      `SELECT c.tenant_id, count(*)::int AS count
         FROM email_credit_charge c
         LEFT JOIN email_relay_message m
           ON m.tenant_id = c.tenant_id AND m.idempotency_key = c.message_key
          AND m.deleted_at IS NULL
        WHERE c.status = 'charged' AND c.deleted_at IS NULL
          AND c.updated_at >= ? AND c.updated_at < ?
          AND (m.id IS NULL OR (m.ses_message_id IS NULL AND m.failed_at IS NULL))
        GROUP BY c.tenant_id
        ORDER BY c.tenant_id`,
      [window.from, window.staleBefore]
    )
  }

  /**
   * Marketing messages SES took (a message id kept) with no credit taken
   * for their key, sent once the shop had an e-mail wallet (messages before
   * the credits began are not charged after the fact).
   */
  @InjectManager()
  async emailUnbilled(
    from: Date,
    take: number,
    after: string | null,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<EmailUnbilled[]> {
    return await rowsOf<EmailUnbilled>(
      sharedContext.manager as Executor,
      `SELECT m.id, m.tenant_id, m.idempotency_key
         FROM email_relay_message m
         JOIN email_credit_wallet w ON w.tenant_id = m.tenant_id AND w.deleted_at IS NULL
        WHERE m.stream = 'marketing' AND m.ses_message_id IS NOT NULL
          AND m.failed_at IS NULL AND m.deleted_at IS NULL
          AND m.created_at >= ? AND m.created_at >= w.created_at AND m.id > ?
          AND NOT EXISTS (
            SELECT 1 FROM email_credit_charge c
             WHERE c.tenant_id = m.tenant_id AND c.message_key = m.idempotency_key
               AND c.status = 'charged' AND c.deleted_at IS NULL)
        ORDER BY m.id
        LIMIT ?`,
      [from, after ?? "", take]
    )
  }

  /**
   * A charge whose send SES refused for certain given back: only while its
   * claim is still marked failed, checked under the wallet's lock (a retry
   * that took the key again first finds its credit taken and uses it). To
   * the bucket it came from; an allowance credit of a month already rolled
   * expired with it. `released`: the charge was let go; `credited`: a
   * credit came back.
   */
  @InjectTransactionManager()
  async refundFailedEmail(
    tenantId: string,
    key: string,
    now: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ released: boolean; credited: boolean }> {
    const manager = sharedContext.transactionManager as Executor
    const wallet = await this.lockEmailWallet(manager, tenantId, now)
    const [released] = await rowsOf<{ bucket: EmailCreditBucket; period: string }>(
      manager,
      `UPDATE email_credit_charge SET status = 'released', updated_at = ?
        WHERE tenant_id = ? AND message_key = ? AND status = 'charged' AND deleted_at IS NULL
          AND EXISTS (
            SELECT 1 FROM email_relay_message m
             WHERE m.tenant_id = ? AND m.idempotency_key = ?
               AND m.failed_at IS NOT NULL AND m.ses_message_id IS NULL AND m.deleted_at IS NULL)
        RETURNING bucket, period`,
      [now, tenantId, key, tenantId, key]
    )
    if (!released) {
      return { released: false, credited: false }
    }
    if (released.bucket === "plan" && released.period !== wallet.plan_period) {
      return { released: true, credited: false }
    }
    const column = released.bucket === "plan" ? "plan_balance" : "purchased_balance"
    await manager.execute(
      `UPDATE email_credit_wallet SET ${column} = ${column} + 1, updated_at = now()
        WHERE tenant_id = ? AND deleted_at IS NULL`,
      [tenantId]
    )
    return { released: true, credited: true }
  }

  /**
   * Every e-mail wallet whose balances do not follow from its rows: bought
   * credits are the bought ledger rows less the bought charges taken; the
   * month's allowance less this month's allowance charges taken is what is
   * left of it. One statement, one snapshot; reported, never mended.
   */
  @InjectManager()
  async emailWalletMismatches(
    @MedusaContext() sharedContext: Context = {}
  ): Promise<EmailWalletMismatch[]> {
    const rows = await rowsOf<{
      tenant_id: string
      plan_balance: string
      purchased_balance: string
      // Text: sums and counts are bigints, which the driver hands back as strings
      expected_plan: string
      expected_purchased: string
    }>(
      sharedContext.manager as Executor,
      `WITH bought AS (
         SELECT tenant_id, COALESCE(SUM(amount), 0)::bigint AS amount
           FROM email_credit_entry WHERE bucket = 'purchased' AND deleted_at IS NULL
          GROUP BY tenant_id
       ), taken AS (
         SELECT c.tenant_id,
                count(*) FILTER (WHERE c.bucket = 'purchased')::bigint AS purchased,
                count(*) FILTER (WHERE c.bucket = 'plan' AND c.period = w.plan_period)::bigint AS plan
           FROM email_credit_charge c
           JOIN email_credit_wallet w ON w.tenant_id = c.tenant_id AND w.deleted_at IS NULL
          WHERE c.status = 'charged' AND c.deleted_at IS NULL
          GROUP BY c.tenant_id
       )
       SELECT w.tenant_id, w.plan_balance::text AS plan_balance,
              w.purchased_balance::text AS purchased_balance,
              (w.plan_allowance - COALESCE(t.plan, 0))::text AS expected_plan,
              (COALESCE(b.amount, 0) - COALESCE(t.purchased, 0))::text AS expected_purchased
         FROM email_credit_wallet w
         LEFT JOIN bought b ON b.tenant_id = w.tenant_id
         LEFT JOIN taken t ON t.tenant_id = w.tenant_id
        WHERE w.deleted_at IS NULL
          AND (w.plan_balance <> w.plan_allowance - COALESCE(t.plan, 0)
               OR w.purchased_balance <> COALESCE(b.amount, 0) - COALESCE(t.purchased, 0))
        ORDER BY 1
        LIMIT 1000`,
      []
    )
    return rows.map((row) => ({
      tenant_id: row.tenant_id,
      wallet: { plan: Number(row.plan_balance), purchased: Number(row.purchased_balance) },
      expected: { plan: Number(row.expected_plan), purchased: Number(row.expected_purchased) },
    }))
  }
}
