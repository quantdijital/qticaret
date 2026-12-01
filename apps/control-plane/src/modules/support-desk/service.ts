import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  generateEntityId,
} from "@medusajs/framework/utils"
import {
  SUPPORT_DAILY_MAX,
  SUPPORT_OPEN_MAX,
  SUPPORT_THREAD_MAX,
} from "@qticaret/types/control-plane"
import type { SupportCategory } from "@qticaret/types/control-plane"
import { bindAttachments } from "./attachments"
import { SupportDeskAttachments } from "./service-attachments"
import { REQUEST_COLUMNS, istanbulDayStart, rowsOf } from "./sql"
import type { Executor, Side, SupportRequestRow } from "./sql"

export interface Author {
  id: string
  name: string
}

export interface OpenRequestInput {
  tenantId: string
  subject: string
  category: SupportCategory
  body: string
  author: Author
  /** The shop's own pending images the first message carries. */
  attachmentIds?: readonly string[] | undefined
  now: Date
}

export interface AddMessageInput {
  requestId: string
  /** The shop's id when the shop writes (its own requests only); null for staff. */
  tenantId: string | null
  side: Side
  /** A staff note the shop never sees; never the shop's. */
  internal: boolean
  author: Author
  body: string
  /** The sender's own pending images (the shop's, or this staff member's). */
  attachmentIds?: readonly string[] | undefined
  now: Date
}

/** Who acts on a request: a shop (its own only) or staff (any). */
export interface Actor {
  requestId: string
  tenantId: string | null
}

const conflict = (key: string) => new MedusaError(MedusaError.Types.CONFLICT, key)

/** The shop hears the contract's key; staff the control plane's. */
const unknown = (tenantId: string | null) =>
  new MedusaError(
    MedusaError.Types.NOT_FOUND,
    tenantId === null ? "cp.support_unknown" : "support.request_unknown"
  )

const manager = (context: Context) => context.transactionManager as Executor

/** The request locked for this transaction, the shop's own when a shop acts; or 404. */
async function locked(context: Context, actor: Actor): Promise<SupportRequestRow> {
  const [row] = await rowsOf<SupportRequestRow>(
    manager(context),
    `SELECT ${REQUEST_COLUMNS} FROM support_request
      WHERE id = ? AND deleted_at IS NULL ${actor.tenantId === null ? "" : "AND tenant_id = ?"}
      FOR UPDATE`,
    actor.tenantId === null ? [actor.requestId] : [actor.requestId, actor.tenantId]
  )
  if (!row) {
    throw unknown(actor.tenantId)
  }
  return row
}

async function openCount(context: Context, tenantId: string): Promise<number> {
  const [row] = await rowsOf<{ count: number }>(
    manager(context),
    `SELECT count(*)::int AS count FROM support_request
      WHERE tenant_id = ? AND status = 'open' AND deleted_at IS NULL`,
    [tenantId]
  )
  return row?.count ?? 0
}

/**
 * The support desk (adr/0061 Ek "Destek talepleri"): every change is one
 * transaction over the request's row, locked, so two answers at once count
 * and stamp in turn. A shop's limits (open at once, opened a day, a
 * thread's length) are held here, under a lock per shop.
 */
class SupportDeskModuleService extends SupportDeskAttachments {
  /** A shop's new request and its first message. 409 past its open or daily limit. */
  @InjectTransactionManager()
  async openRequest(
    input: OpenRequestInput,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<SupportRequestRow> {
    const db = manager(sharedContext)
    // One shop's opens in turn, so two at once cannot both pass the limits
    await db.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [
      `support_desk:${input.tenantId}`,
    ])
    if ((await openCount(sharedContext, input.tenantId)) >= SUPPORT_OPEN_MAX) {
      throw conflict("support.too_many_open")
    }
    const [today] = await rowsOf<{ count: number }>(
      db,
      `SELECT count(*)::int AS count FROM support_request
        WHERE tenant_id = ? AND created_at >= ? AND deleted_at IS NULL`,
      [input.tenantId, istanbulDayStart(input.now)]
    )
    if ((today?.count ?? 0) >= SUPPORT_DAILY_MAX) {
      throw conflict("support.daily_limit")
    }
    const now = input.now
    // Review L2: the shop's own running number, under the same lock (deleted rows counted)
    const [last] = await rowsOf<{ number: number }>(
      db,
      `SELECT coalesce(max(number), 0)::int AS number FROM support_request WHERE tenant_id = ?`,
      [input.tenantId]
    )
    const [row] = await rowsOf<SupportRequestRow>(
      db,
      `INSERT INTO support_request
         (id, number, tenant_id, subject, category, status, last_public_from, opened_by_id,
          opened_by_name, last_message_at, last_shop_at, shop_read_at, message_count, created_at,
          updated_at)
       VALUES (?, ?, ?, ?, ?, 'open', 'shop', ?, ?, ?, ?, ?, 1, ?, ?)
       RETURNING ${REQUEST_COLUMNS}`,
      [
        generateEntityId(undefined, "supreq"),
        (last?.number ?? 0) + 1,
        input.tenantId,
        input.subject,
        input.category,
        input.author.id,
        input.author.name,
        now,
        now,
        now,
        now,
        now,
      ]
    )
    if (!row) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "support.unavailable")
    }
    const messageId = generateEntityId(undefined, "supmsg")
    await db.execute(
      `INSERT INTO support_message
         (id, side, internal, author_id, author_name, body, request_id, created_at, updated_at)
       VALUES (?, 'shop', false, ?, ?, ?, ?, ?, ?)`,
      [messageId, input.author.id, input.author.name, input.body, row.id, now, now]
    )
    await bindAttachments(db, {
      ids: input.attachmentIds ?? [],
      tenantId: input.tenantId,
      side: "shop",
      uploaderId: input.tenantId,
      requestId: row.id,
      messageId,
      now,
    })
    return row
  }

  /**
   * A message on a request: the shop's answer, a staff reply or a staff
   * note. A closed request takes notes only (409 `support.closed`); a full
   * thread nothing (409 `support.thread_full`: public messages counted for
   * a public one, so staff notes never fill the shop's thread; notes have
   * their own bound). A public message says who owes the next word; its
   * writer's side has read everything up to it. A note touches nothing the
   * shop sees (its last message time least of all: review M1).
   */
  @InjectTransactionManager()
  async addMessage(
    input: AddMessageInput,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ request: SupportRequestRow; before: SupportRequestRow; messageId: string }> {
    const internal = input.side === "staff" && input.internal
    const before = await locked(sharedContext, input)
    if (before.status === "closed" && !internal) {
      throw conflict("support.closed")
    }
    const db = manager(sharedContext)
    const [counted] = await rowsOf<{ count: number }>(
      db,
      `SELECT count(*)::int AS count FROM support_message
        WHERE request_id = ? AND internal = ? AND deleted_at IS NULL`,
      [before.id, internal]
    )
    if ((counted?.count ?? 0) >= SUPPORT_THREAD_MAX) {
      throw conflict("support.thread_full")
    }
    const messageId = generateEntityId(undefined, "supmsg")
    const now = input.now
    await db.execute(
      `INSERT INTO support_message
         (id, side, internal, author_id, author_name, body, request_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        messageId,
        input.side,
        internal,
        input.author.id,
        input.author.name,
        input.body,
        before.id,
        now,
        now,
      ]
    )
    // A shop's images are the shop's own uploads; a staff member's their own
    await bindAttachments(db, {
      ids: input.attachmentIds ?? [],
      tenantId: before.tenant_id,
      side: input.side,
      uploaderId: input.side === "shop" ? before.tenant_id : input.author.id,
      requestId: before.id,
      messageId,
      now,
    })
    const sets = ["message_count = message_count + 1", "updated_at = ?"]
    const params: unknown[] = [now]
    if (input.side === "shop") {
      sets.push(
        "last_message_at = ?",
        "last_public_from = 'shop'",
        "last_shop_at = ?",
        "shop_read_at = ?"
      )
      params.push(now, now, now)
    } else if (internal) {
      sets.push("staff_read_at = ?")
      params.push(now)
    } else {
      sets.push(
        "last_message_at = ?",
        "last_public_from = 'staff'",
        "last_staff_at = ?",
        "staff_read_at = ?"
      )
      params.push(now, now, now)
    }
    const [request] = await rowsOf<SupportRequestRow>(
      db,
      `UPDATE support_request SET ${sets.join(", ")} WHERE id = ? RETURNING ${REQUEST_COLUMNS}`,
      [...params, before.id]
    )
    return { request: request ?? before, before, messageId }
  }

  /**
   * Closed or opened again, by the shop or staff. Already so: unchanged. A
   * shop reopening counts against its open limit.
   */
  @InjectTransactionManager()
  async setStatus(
    actor: Actor & { action: "close" | "reopen"; now: Date },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ request: SupportRequestRow; before: SupportRequestRow }> {
    const before = await locked(sharedContext, actor)
    const target = actor.action === "close" ? "closed" : "open"
    if (before.status === target) {
      return { request: before, before }
    }
    if (target === "open" && actor.tenantId !== null) {
      if ((await openCount(sharedContext, actor.tenantId)) >= SUPPORT_OPEN_MAX) {
        throw conflict("support.too_many_open")
      }
    }
    const [request] = await rowsOf<SupportRequestRow>(
      manager(sharedContext),
      `UPDATE support_request SET status = ?, closed_at = ?, updated_at = ?
        WHERE id = ? RETURNING ${REQUEST_COLUMNS}`,
      [target, target === "closed" ? actor.now : null, actor.now, before.id]
    )
    return { request: request ?? before, before }
  }

  /** The side's read mark moved to now. */
  @InjectTransactionManager()
  async markRead(
    actor: Actor & { side: Side; now: Date },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<SupportRequestRow> {
    const before = await locked(sharedContext, actor)
    const column = actor.side === "shop" ? "shop_read_at" : "staff_read_at"
    const [request] = await rowsOf<SupportRequestRow>(
      manager(sharedContext),
      `UPDATE support_request SET ${column} = ? WHERE id = ? RETURNING ${REQUEST_COLUMNS}`,
      [actor.now, before.id]
    )
    return request ?? before
  }

  /** Who on the staff looks after it (null: nobody). */
  @InjectTransactionManager()
  async assign(
    input: { requestId: string; assigneeId: string | null; now: Date },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ request: SupportRequestRow; before: SupportRequestRow }> {
    const before = await locked(sharedContext, { requestId: input.requestId, tenantId: null })
    const [request] = await rowsOf<SupportRequestRow>(
      manager(sharedContext),
      `UPDATE support_request SET assignee_id = ?, updated_at = ? WHERE id = ? RETURNING ${REQUEST_COLUMNS}`,
      [input.assigneeId, input.now, before.id]
    )
    return { request: request ?? before, before }
  }

  /**
   * "Kalıcı sil" (docs/kvkk-envanter.md): every request of the shop, their
   * messages and images (pending ones too) gone; how many requests.
   */
  @InjectTransactionManager()
  async forgetTenant(tenantId: string, @MedusaContext() sharedContext: Context = {}) {
    const rows = await rowsOf<{ id: string }>(
      manager(sharedContext),
      `DELETE FROM support_request WHERE tenant_id = ? RETURNING id`,
      [tenantId]
    )
    // Sent images went with their requests; pending ones (no request yet) go here
    await manager(sharedContext).execute(`DELETE FROM support_attachment WHERE tenant_id = ?`, [
      tenantId,
    ])
    return rows.length
  }

  /** Undo: a request opened by a workflow that then failed, its messages with it. */
  @InjectTransactionManager()
  async dropRequest(requestId: string, @MedusaContext() sharedContext: Context = {}) {
    await manager(sharedContext).execute(`DELETE FROM support_request WHERE id = ?`, [requestId])
  }

  /** Undo: a message taken back and the request's fields put back as they were. */
  @InjectTransactionManager()
  async restore(
    before: SupportRequestRow,
    messageId: string | null,
    @MedusaContext() sharedContext: Context = {}
  ) {
    const db = manager(sharedContext)
    if (messageId) {
      await db.execute(`DELETE FROM support_message WHERE id = ?`, [messageId])
    }
    await db.execute(
      `UPDATE support_request SET status = ?, last_public_from = ?, assignee_id = ?,
         last_message_at = ?, last_shop_at = ?, last_staff_at = ?, shop_read_at = ?,
         staff_read_at = ?, closed_at = ?, message_count = ?
       WHERE id = ?`,
      [
        before.status,
        before.last_public_from,
        before.assignee_id,
        before.last_message_at,
        before.last_shop_at,
        before.last_staff_at,
        before.shop_read_at,
        before.staff_read_at,
        before.closed_at,
        before.message_count,
        before.id,
      ]
    )
  }
}

export default SupportDeskModuleService
