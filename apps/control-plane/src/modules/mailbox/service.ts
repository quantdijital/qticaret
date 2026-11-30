import type { Context } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"
import type { PaymentMethod } from "@qticaret/types/control-plane"
import { MailboxAccount, MailboxDomain, MailboxOrder } from "./models/mailbox"

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

const rowsOf = async <T>(executor: Executor, sql: string, params: unknown[]): Promise<T[]> =>
  (await executor.execute(sql, params)) as T[]

const managerOf = (context: Context): Executor =>
  (context.transactionManager ?? context.manager) as Executor

export interface MailboxOrderRow {
  id: string
  tenant_id: string
  count: number
  unit_price: number
  currency: string
  status: "pending" | "paid" | "cancelled"
  method: PaymentMethod | null
  reference: string | null
  requested_by: string | null
  decided_by: string | null
  requested_at: Date
  decided_at: Date | null
}

const ORDER_COLUMNS = `id, tenant_id, count, unit_price, currency, status, method, reference,
  requested_by, decided_by, requested_at, decided_at`

export type Reservation =
  { kind: "reserved"; id: string } | { kind: "limit" } | { kind: "taken" } | { kind: "not_enabled" }

/** A mailbox row the provider may still hold though no make finished (review O1). */
export interface LeftoverRow {
  id: string
  domain: string
  local_part: string
  status: "creating" | "orphan"
}

/** A make that died this long ago (still `creating`) no longer holds its place. */
export const STALE_CREATING_MS = 10 * 60 * 1000

/**
 * The mailboxes' records (docs/27 M7): a shop's domain, its mailboxes and
 * its requests for more. Taking a place for a new mailbox is one
 * transaction with the domain's row locked, so two makes at once never
 * pass the allowance together and an address is taken once.
 */
class MailboxModuleService extends MedusaService({ MailboxDomain, MailboxAccount, MailboxOrder }) {
  /** The extra mailboxes paid for and not cancelled. */
  @InjectManager()
  async paidExtra(tenantId: string, @MedusaContext() sharedContext: Context = {}): Promise<number> {
    const [row] = await rowsOf<{ total: string | number | null }>(
      managerOf(sharedContext),
      `SELECT COALESCE(sum(count), 0) AS total FROM mailbox_order
        WHERE tenant_id = ? AND status = 'paid' AND deleted_at IS NULL`,
      [tenantId]
    )
    return Number(row?.total ?? 0)
  }

  /**
   * The shop's rows the provider may hold with no make behind them
   * (review O1): `creating` ones older than `STALE_CREATING_MS` and
   * `orphan` ones. The caller deletes each at the provider first and only
   * then its row; one the provider keeps stays (it holds its place).
   */
  @InjectManager()
  async leftoverMailboxes(
    input: { tenantId: string; now: Date; take: number },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<LeftoverRow[]> {
    return await rowsOf<LeftoverRow>(
      managerOf(sharedContext),
      `SELECT id, domain, local_part, status FROM mailbox_account
        WHERE tenant_id = ? AND deleted_at IS NULL
          AND (status = 'orphan' OR (status = 'creating' AND updated_at < ?))
        ORDER BY created_at ASC
        LIMIT ?`,
      [input.tenantId, new Date(input.now.getTime() - STALE_CREATING_MS), input.take]
    )
  }

  /** The shops holding live or suspended mailboxes (review O2: kept in step with the shop's status). */
  @InjectManager()
  async tenantsWithMailboxes(
    take: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<string[]> {
    const rows = await rowsOf<{ tenant_id: string }>(
      managerOf(sharedContext),
      `SELECT DISTINCT tenant_id FROM mailbox_account
        WHERE deleted_at IS NULL AND status IN ('active', 'suspended')
        ORDER BY tenant_id
        LIMIT ?`,
      [take]
    )
    return rows.map((row) => row.tenant_id)
  }

  /**
   * A place for one mailbox, `creating`, if the shop is under `allowance`
   * and the address is free. Leftovers are not let go here: only once the
   * provider has deleted them (`leftoverMailboxes`). The domain's row gone
   * meanwhile (mailboxes turned off) answers `not_enabled` (review D3).
   */
  @InjectTransactionManager()
  async reserveMailbox(
    input: {
      tenantId: string
      domainId: string
      domain: string
      localPart: string
      allowance: number
      quotaMb: number
      sendsPerHour: number
      now: Date
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Reservation> {
    const manager = sharedContext.transactionManager as Executor
    const [domain] = await rowsOf<{ id: string }>(
      manager,
      `SELECT id FROM mailbox_domain
        WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL FOR UPDATE`,
      [input.domainId, input.tenantId]
    )
    if (!domain) {
      return { kind: "not_enabled" }
    }
    const [held] = await rowsOf<{ count: string | number }>(
      manager,
      `SELECT count(*) AS count FROM mailbox_account WHERE tenant_id = ? AND deleted_at IS NULL`,
      [input.tenantId]
    )
    if (Number(held?.count ?? 0) >= input.allowance) {
      return { kind: "limit" }
    }
    const [made] = await rowsOf<{ id: string }>(
      manager,
      `INSERT INTO mailbox_account
         (id, tenant_id, domain, local_part, status, quota_mb, sends_per_hour, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'creating', ?, ?, ?, ?)
       ON CONFLICT (domain, local_part) WHERE deleted_at IS NULL DO NOTHING
       RETURNING id`,
      [
        generateEntityId(undefined, "mbx"),
        input.tenantId,
        input.domain,
        input.localPart,
        input.quotaMb,
        input.sendsPerHour,
        input.now,
        input.now,
      ]
    )
    return made ? { kind: "reserved", id: made.id } : { kind: "taken" }
  }

  /** A request for `count` more; `null` while one is pending (the partial unique index decides). */
  @InjectManager()
  async requestOrder(
    input: {
      tenantId: string
      count: number
      unitPrice: number
      requestedBy: string | null
      now: Date
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<MailboxOrderRow | null> {
    const [row] = await rowsOf<MailboxOrderRow>(
      managerOf(sharedContext),
      `INSERT INTO mailbox_order
         (id, tenant_id, count, unit_price, currency, status, requested_by, requested_at,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, 'TRY', 'pending', ?, ?, ?, ?)
       ON CONFLICT (tenant_id) WHERE status = 'pending' AND deleted_at IS NULL DO NOTHING
       RETURNING ${ORDER_COLUMNS}`,
      [
        generateEntityId(undefined, "mbord"),
        input.tenantId,
        input.count,
        input.unitPrice,
        input.requestedBy,
        input.now,
        input.now,
        input.now,
      ]
    )
    return row ?? null
  }

  /**
   * Staff decide a request: `paid` (only a pending one; marked twice it
   * answers `applied: false`) or `cancelled` (a pending or a paid one: a
   * paid one cancelled ends its mailboxes' monthly fee and their places).
   */
  @InjectManager()
  async decideOrder(
    input: {
      orderId: string
      to: "paid" | "cancelled"
      actor: string
      method?: PaymentMethod | null
      reference?: string | null
      now: Date
    },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ applied: boolean; order: MailboxOrderRow }> {
    const manager = managerOf(sharedContext)
    // A paid one may also be cancelled; only a pending one is paid
    const alsoPaid = input.to === "cancelled"
    const [changed] = await rowsOf<MailboxOrderRow>(
      manager,
      `UPDATE mailbox_order SET status = ?, method = COALESCE(?, method),
              reference = COALESCE(?, reference), decided_by = ?, decided_at = ?, updated_at = now()
        WHERE id = ? AND (status = 'pending' OR (? AND status = 'paid')) AND deleted_at IS NULL
        RETURNING ${ORDER_COLUMNS}`,
      [
        input.to,
        input.method ?? null,
        input.reference ?? null,
        input.actor,
        input.now,
        input.orderId,
        alsoPaid,
      ]
    )
    if (changed) {
      return { applied: true, order: changed }
    }
    const [order] = await rowsOf<MailboxOrderRow>(
      manager,
      `SELECT ${ORDER_COLUMNS} FROM mailbox_order WHERE id = ? AND deleted_at IS NULL`,
      [input.orderId]
    )
    if (!order) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "cp.mailbox_order_not_found")
    }
    if (order.status === input.to) {
      return { applied: false, order }
    }
    throw new MedusaError(MedusaError.Types.CONFLICT, "cp.mailbox_order_closed")
  }

  /**
   * Whether the shop's free forwarding (docs/27 M6, `email_forwarding` of
   * the e-mail module) is on: mailboxes and forwarding never share a
   * domain. Read here, outside a transaction, as a plain query; a database
   * without that table yet (M6 not migrated) has no forwarding.
   */
  @InjectManager()
  async forwardingEnabled(
    tenantId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const manager = managerOf(sharedContext)
    const [table] = await rowsOf<{ name: string | null }>(
      manager,
      `SELECT to_regclass('email_forwarding')::text AS name`,
      []
    )
    if (!table?.name) {
      return false
    }
    const [row] = await rowsOf<{ enabled: boolean }>(
      manager,
      `SELECT enabled FROM email_forwarding WHERE tenant_id = ? AND deleted_at IS NULL LIMIT 1`,
      [tenantId]
    )
    return row?.enabled === true
  }

  /** Requests for the staff's list: the pending first, newest first. */
  @InjectManager()
  async listOrders(
    input: { status: "pending" | "paid" | "cancelled" | null; take: number },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<MailboxOrderRow[]> {
    return await rowsOf<MailboxOrderRow>(
      managerOf(sharedContext),
      `SELECT ${ORDER_COLUMNS} FROM mailbox_order
        WHERE deleted_at IS NULL AND (?::text IS NULL OR status = ?)
        ORDER BY (status = 'pending') DESC, requested_at DESC
        LIMIT ?`,
      [input.status, input.status, input.take]
    )
  }
}

export default MailboxModuleService
