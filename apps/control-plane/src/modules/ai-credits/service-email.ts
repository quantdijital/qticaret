import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  generateEntityId,
} from "@medusajs/framework/utils"
import { istanbulMonth } from "../../lib/ai-credits/period"
import { ID_MAX, movedCredits, noteOf, requiredLine } from "./inputs"
import type { EmailCreditBucket } from "./models/email-credit"
import { STALE, isStale, rowsOf, wholeCredits } from "./sql"
import type { Executor, Stale } from "./sql"
import { AiCreditClosing } from "./service-closing"

export interface EmailWalletRow {
  plan_balance: number
  plan_period: string | null
  plan_allowance: number
  purchased_balance: number
}

/** The e-mail wallet as the shop sees it: made current, with the month's use. */
export interface EmailWalletView extends EmailWalletRow {
  plan_period: string
  used_this_month: number
}

/** A marketing message's charge: taken now, taken before (a retry), or no credit left. */
export type EmailCharge =
  { kind: "charged"; bucket: EmailCreditBucket } | { kind: "already" } | { kind: "exhausted" }

/** The e-mail wallet's clock: the time and the month's allowance (null: not read). */
export interface EmailClock {
  now: Date
  grant: number | null
}

export interface EmailPurchase {
  tenantId: string
  credits: number
  grantRef: string
  actor: string
  note?: string | null
}

const EMAIL_WALLET_COLUMNS = "plan_balance, plan_period, plan_allowance, purchased_balance"

/** A message's key as the relay takes it (its idempotency key; the schema's shape). */
const MESSAGE_KEY = /^[A-Za-z0-9_.:@-]{1,200}$/

const messageKeyOf = (key: string): string => {
  if (!MESSAGE_KEY.test(key)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.email_credit_key_invalid")
  }
  return key
}

const ledgerId = () => generateEntityId(undefined, "ement")

/**
 * Marketing e-mail credits (docs/27 M2). Every change runs in one
 * transaction that first creates the shop's e-mail wallet if it has none
 * and locks its row, so one shop's charges, releases and top-ups run one
 * after another; then rolls the month (the old month's allowance expires,
 * the new one is written once under `plan:<shop>:<month>`), then makes its
 * change with one conditional statement. A message's charge is unique by
 * its key: a retry of a message whose credit was taken takes nothing.
 */
export class EmailCredits extends AiCreditClosing {
  /** The e-mail wallet's month (a hint to read the allowance first); undefined without one. */
  @InjectManager()
  async emailPlanPeriodOf(
    tenantId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string | null | undefined> {
    const [row] = await rowsOf<{ plan_period: string | null }>(
      sharedContext.manager as Executor,
      "SELECT plan_period FROM email_credit_wallet WHERE tenant_id = ? AND deleted_at IS NULL",
      [tenantId]
    )
    return row ? row.plan_period : undefined
  }

  /** The wallet created if missing and locked for the transaction, its month not rolled. */
  protected async lockEmailWallet(
    manager: Executor,
    tenantId: string,
    now: Date
  ): Promise<EmailWalletRow> {
    await manager.execute(
      `INSERT INTO email_credit_wallet
         (id, tenant_id, plan_balance, plan_allowance, purchased_balance, created_at, updated_at)
       VALUES (?, ?, 0, 0, 0, ?, ?)
       ON CONFLICT (tenant_id) WHERE deleted_at IS NULL DO NOTHING`,
      [generateEntityId(undefined, "emwal"), tenantId, now, now]
    )
    const [locked] = await rowsOf<EmailWalletRow>(
      manager,
      `SELECT ${EMAIL_WALLET_COLUMNS} FROM email_credit_wallet
        WHERE tenant_id = ? AND deleted_at IS NULL FOR UPDATE`,
      [tenantId]
    )
    if (!locked) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "cp.email_credit_wallet_missing")
    }
    return locked
  }

  /** Locked and its month made current; `STALE` when behind and no allowance was brought. */
  protected async touchEmail(
    manager: Executor,
    tenantId: string,
    clock: EmailClock
  ): Promise<EmailWalletRow | Stale> {
    const wallet = await this.lockEmailWallet(manager, tenantId, clock.now)
    const period = istanbulMonth(clock.now)
    if (wallet.plan_period !== null && wallet.plan_period >= period) {
      return wallet
    }
    if (clock.grant === null) {
      return STALE
    }
    const grant = wholeCredits(clock.grant)
    const [rolled] = await rowsOf<EmailWalletRow>(
      manager,
      `UPDATE email_credit_wallet SET plan_balance = ?, plan_allowance = ?, plan_period = ?,
              updated_at = now()
        WHERE tenant_id = ? AND deleted_at IS NULL AND (plan_period IS NULL OR plan_period < ?)
        RETURNING ${EMAIL_WALLET_COLUMNS}`,
      [grant, grant, period, tenantId, period]
    )
    if (!rolled) {
      return wallet
    }
    const rows: unknown[][] = []
    if (wallet.plan_balance > 0) {
      rows.push([
        ledgerId(),
        tenantId,
        "expire",
        -wallet.plan_balance,
        "plan",
        null,
        `plan:${wallet.plan_period ?? "-"}`,
      ])
    }
    if (grant > 0) {
      rows.push([
        ledgerId(),
        tenantId,
        "grant_plan_monthly",
        grant,
        "plan",
        `plan:${tenantId}:${period}`,
        `plan:${period}`,
      ])
    }
    for (const row of rows) {
      await manager.execute(
        `INSERT INTO email_credit_entry
           (id, tenant_id, kind, amount, bucket, grant_ref, note, actor, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'system', ?, ?)`,
        [...row, clock.now, clock.now]
      )
    }
    return rolled
  }

  /**
   * One marketing message's credit (docs/27 M2), the month's allowance
   * first, then bought credits. The same key again takes nothing
   * (`already`), also after a crash between the charge and the send; a key
   * whose credit was given back (`releaseEmail`) is charged anew.
   */
  @InjectTransactionManager()
  async chargeEmail(
    tenantId: string,
    key: string,
    clock: EmailClock,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<EmailCharge | Stale> {
    const manager = sharedContext.transactionManager as Executor
    const messageKey = messageKeyOf(key)
    const wallet = await this.touchEmail(manager, tenantId, clock)
    if (isStale(wallet)) {
      return STALE
    }
    const [held] = await rowsOf<{ status: string }>(
      manager,
      `SELECT status FROM email_credit_charge
        WHERE tenant_id = ? AND message_key = ? AND deleted_at IS NULL`,
      [tenantId, messageKey]
    )
    if (held?.status === "charged") {
      return { kind: "already" }
    }
    const bucket: EmailCreditBucket | null =
      wallet.plan_balance > 0 ? "plan" : wallet.purchased_balance > 0 ? "purchased" : null
    if (bucket === null) {
      return { kind: "exhausted" }
    }
    const column = bucket === "plan" ? "plan_balance" : "purchased_balance"
    const [taken] = await rowsOf<{ id: string }>(
      manager,
      `UPDATE email_credit_wallet SET ${column} = ${column} - 1, updated_at = now()
        WHERE tenant_id = ? AND deleted_at IS NULL AND ${column} > 0
        RETURNING id`,
      [tenantId]
    )
    if (!taken) {
      return { kind: "exhausted" }
    }
    const period = istanbulMonth(clock.now)
    if (held) {
      // Given back after a failed send: this try takes it again
      await manager.execute(
        `UPDATE email_credit_charge SET status = 'charged', bucket = ?, period = ?, updated_at = ?
          WHERE tenant_id = ? AND message_key = ? AND deleted_at IS NULL`,
        [bucket, period, clock.now, tenantId, messageKey]
      )
    } else {
      await manager.execute(
        `INSERT INTO email_credit_charge
           (id, tenant_id, message_key, bucket, status, period, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'charged', ?, ?, ?)`,
        [
          generateEntityId(undefined, "emchg"),
          tenantId,
          messageKey,
          bucket,
          period,
          clock.now,
          clock.now,
        ]
      )
    }
    return { kind: "charged", bucket }
  }

  /**
   * A charged message's credit given back (its send failed, so the shop
   * will try the key again). To the bucket it came from; an allowance
   * credit of a month already rolled is not given back (it expired).
   * True when a credit came back.
   */
  @InjectTransactionManager()
  async releaseEmail(
    tenantId: string,
    key: string,
    now: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const manager = sharedContext.transactionManager as Executor
    const messageKey = messageKeyOf(key)
    const wallet = await this.lockEmailWallet(manager, tenantId, now)
    const [released] = await rowsOf<{ bucket: EmailCreditBucket; period: string }>(
      manager,
      `UPDATE email_credit_charge SET status = 'released', updated_at = ?
        WHERE tenant_id = ? AND message_key = ? AND status = 'charged' AND deleted_at IS NULL
        RETURNING bucket, period`,
      [now, tenantId, messageKey]
    )
    if (!released) {
      return false
    }
    if (released.bucket === "plan" && released.period !== wallet.plan_period) {
      return false
    }
    const column = released.bucket === "plan" ? "plan_balance" : "purchased_balance"
    await manager.execute(
      `UPDATE email_credit_wallet SET ${column} = ${column} + 1, updated_at = now()
        WHERE tenant_id = ? AND deleted_at IS NULL`,
      [tenantId]
    )
    return true
  }

  /**
   * The wallet as the shop sees it, read without a lock or a write (security
   * review B3): a month behind shows the month's allowance as the next
   * charge will roll it (`STALE` when that allowance was not brought); a
   * shop with no wallet yet shows the same with nothing bought.
   */
  @InjectManager()
  async emailWallet(
    tenantId: string,
    clock: EmailClock,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<EmailWalletView | Stale> {
    const manager = sharedContext.manager as Executor
    const period = istanbulMonth(clock.now)
    const [row] = await rowsOf<EmailWalletRow>(
      manager,
      `SELECT ${EMAIL_WALLET_COLUMNS} FROM email_credit_wallet
        WHERE tenant_id = ? AND deleted_at IS NULL`,
      [tenantId]
    )
    let wallet: EmailWalletRow
    if (row && row.plan_period !== null && row.plan_period >= period) {
      wallet = row
    } else if (clock.grant === null) {
      return STALE
    } else {
      const grant = wholeCredits(clock.grant)
      wallet = {
        plan_balance: grant,
        plan_allowance: grant,
        plan_period: period,
        purchased_balance: row?.purchased_balance ?? 0,
      }
    }
    const [used] = await rowsOf<{ count: string | number }>(
      manager,
      `SELECT count(*) AS count FROM email_credit_charge
        WHERE tenant_id = ? AND period = ? AND status = 'charged' AND deleted_at IS NULL`,
      [tenantId, period]
    )
    return { ...wallet, plan_period: period, used_this_month: Number(used?.count ?? 0) }
  }

  /**
   * Bought e-mail credits added once in the caller's transaction (a paid
   * request's `order:<id>`): the ledger row goes in first and its unique
   * `grant_ref` decides. Bought credits do not expire. The month is not
   * rolled here: the next charge rolls it.
   */
  protected async addEmailPurchase(
    manager: Executor,
    input: EmailPurchase,
    now: Date
  ): Promise<{ applied: boolean; balance: number }> {
    const credits = movedCredits(input.credits)
    const actor = requiredLine(input.actor, ID_MAX, "actor")
    const note = noteOf(input.note, false)
    const wallet = await this.lockEmailWallet(manager, input.tenantId, now)
    const [written] = await rowsOf<{ id: string }>(
      manager,
      `INSERT INTO email_credit_entry
         (id, tenant_id, kind, amount, bucket, grant_ref, note, actor, created_at, updated_at)
       VALUES (?, ?, 'grant_purchase', ?, 'purchased', ?, ?, ?, ?, ?)
       ON CONFLICT (grant_ref) WHERE grant_ref IS NOT NULL AND deleted_at IS NULL DO NOTHING
       RETURNING id`,
      [ledgerId(), input.tenantId, credits, input.grantRef, note, actor, now, now]
    )
    if (!written) {
      return { applied: false, balance: wallet.purchased_balance }
    }
    const [after] = await rowsOf<{ purchased_balance: number }>(
      manager,
      `UPDATE email_credit_wallet SET purchased_balance = purchased_balance + ?, updated_at = now()
        WHERE tenant_id = ? AND deleted_at IS NULL
        RETURNING purchased_balance`,
      [credits, input.tenantId]
    )
    return {
      applied: true,
      balance: after?.purchased_balance ?? wallet.purchased_balance + credits,
    }
  }
}
