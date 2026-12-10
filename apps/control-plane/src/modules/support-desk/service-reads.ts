import type { Context } from "@medusajs/framework/types"
import { InjectManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import { SUPPORT_LIST_MAX } from "@qticaret/types/control-plane"
import type { SupportCategory } from "@qticaret/types/control-plane"
import { SupportMessage } from "./models/support-message"
import { SupportRequest } from "./models/support-request"
import { MESSAGE_COLUMNS, REQUEST_COLUMNS, rowsOf } from "./sql"
import type { Executor, SupportMessageRow, SupportRequestRow } from "./sql"

/** A request with the shop's unread staff answers beside it. */
export type ShopRequestRow = SupportRequestRow & { unread: number }

/** Staff's list: which requests and which page. */
export interface StaffFilter {
  /** `open`: not closed; `waiting_staff`: open and the shop wrote last; `all`: every one. */
  state: "open" | "waiting_staff" | "closed" | "all"
  tenantId?: string | undefined
  category?: SupportCategory | undefined
  offset: number
  limit: number
}

const manager = (context: Context) => context.manager as Executor

// Staff answers on the request the shop has not read (internal notes never count)
const SHOP_UNREAD = `(SELECT count(*)::int FROM support_message m
   WHERE m.request_id = r.id AND m.deleted_at IS NULL AND m.side = 'staff' AND m.internal = false
     AND m.created_at > coalesce(r.shop_read_at, 'epoch'::timestamptz))`

const STAFF_STATE: Record<StaffFilter["state"], string> = {
  open: "AND r.status = 'open'",
  waiting_staff: "AND r.status = 'open' AND r.last_public_from = 'shop'",
  closed: "AND r.status = 'closed'",
  all: "",
}

const prefixed = (columns: string) =>
  columns
    .split(",")
    .map((column) => `r.${column.trim()}`)
    .join(", ")

/**
 * The support desk's reads (adr/0061 Ek "Destek talepleri"): a shop's own
 * list and threads (internal notes left out here, never filtered later),
 * and staff's list, thread and counts.
 */
export class SupportDeskReads extends MedusaService({ SupportRequest, SupportMessage }) {
  /** The shop's newest requests and their unread staff answers. */
  @InjectManager()
  async listForShop(
    tenantId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ShopRequestRow[]> {
    return await rowsOf<ShopRequestRow>(
      manager(sharedContext),
      `SELECT ${prefixed(REQUEST_COLUMNS)}, ${SHOP_UNREAD} AS unread
         FROM support_request r
        WHERE r.tenant_id = ? AND r.deleted_at IS NULL
        ORDER BY r.last_message_at DESC, r.number DESC
        LIMIT ?`,
      [tenantId, SUPPORT_LIST_MAX]
    )
  }

  /** One of the shop's requests, or null (another shop's is as unknown as none). */
  @InjectManager()
  async requestForShop(
    tenantId: string,
    requestId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<ShopRequestRow | null> {
    const [row] = await rowsOf<ShopRequestRow>(
      manager(sharedContext),
      `SELECT ${prefixed(REQUEST_COLUMNS)}, ${SHOP_UNREAD} AS unread
         FROM support_request r
        WHERE r.id = ? AND r.tenant_id = ? AND r.deleted_at IS NULL`,
      [requestId, tenantId]
    )
    return row ?? null
  }

  /** A request's messages, oldest first; the internal notes only when `internal` is asked. */
  @InjectManager()
  async messagesOf(
    requestId: string,
    options: { internal: boolean },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<SupportMessageRow[]> {
    return await rowsOf<SupportMessageRow>(
      manager(sharedContext),
      `SELECT ${MESSAGE_COLUMNS} FROM support_message
        WHERE request_id = ? AND deleted_at IS NULL ${options.internal ? "" : "AND internal = false"}
        ORDER BY created_at ASC, id ASC`,
      [requestId]
    )
  }

  /**
   * A shop's request's public messages, oldest first: joined on the shop's
   * own id, internal notes left out in the statement itself (review L5).
   */
  @InjectManager()
  async messagesForShop(
    tenantId: string,
    requestId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<SupportMessageRow[]> {
    return await rowsOf<SupportMessageRow>(
      manager(sharedContext),
      `SELECT ${MESSAGE_COLUMNS.split(",")
        .map((column) => `m.${column.trim()}`)
        .join(", ")}
         FROM support_message m
         JOIN support_request r ON r.id = m.request_id AND r.deleted_at IS NULL
        WHERE m.request_id = ? AND r.tenant_id = ? AND m.internal = false
          AND m.deleted_at IS NULL
        ORDER BY m.created_at ASC, m.id ASC`,
      [requestId, tenantId]
    )
  }

  /** Staff's page of requests, most recent activity first, and how many match. */
  @InjectManager()
  async listForStaff(
    filter: StaffFilter,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{ rows: SupportRequestRow[]; count: number }> {
    const where: string[] = [STAFF_STATE[filter.state]]
    const params: unknown[] = []
    if (filter.tenantId) {
      where.push("AND r.tenant_id = ?")
      params.push(filter.tenantId)
    }
    if (filter.category) {
      where.push("AND r.category = ?")
      params.push(filter.category)
    }
    const clause = `FROM support_request r WHERE r.deleted_at IS NULL ${where.join(" ")}`
    const rows = await rowsOf<SupportRequestRow>(
      manager(sharedContext),
      `SELECT ${prefixed(REQUEST_COLUMNS)} ${clause}
        ORDER BY r.last_message_at DESC, r.number DESC LIMIT ? OFFSET ?`,
      [...params, filter.limit, filter.offset]
    )
    const [total] = await rowsOf<{ count: number }>(
      manager(sharedContext),
      `SELECT count(*)::int AS count ${clause}`,
      params
    )
    return { rows, count: total?.count ?? 0 }
  }

  /** One request for staff, or null. */
  @InjectManager()
  async requestForStaff(
    requestId: string,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<SupportRequestRow | null> {
    const [row] = await rowsOf<SupportRequestRow>(
      manager(sharedContext),
      `SELECT ${REQUEST_COLUMNS} FROM support_request WHERE id = ? AND deleted_at IS NULL`,
      [requestId]
    )
    return row ?? null
  }

  /**
   * The menu's and the overview's counts: requests the shop wrote on since
   * staff last read them (`unread`), open ones waiting for staff's answer
   * (`waiting`), every open one (`open`), and since when the longest of
   * those waiting has waited (`oldest_waiting_at`, its shop's last
   * message; null when none waits). With a shop, that shop's alone (its
   * page's summary, stage two of the panel's redesign).
   */
  @InjectManager()
  async staffSummary(
    tenantId: string | null = null,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<{
    unread: number
    waiting: number
    open: number
    oldest_waiting_at: Date | null
  }> {
    const [row] = await rowsOf<{
      unread: number
      waiting: number
      open: number
      oldest_waiting_at: Date | null
    }>(
      manager(sharedContext),
      `SELECT
         count(*) FILTER (WHERE last_shop_at > coalesce(staff_read_at, 'epoch'::timestamptz))::int AS unread,
         count(*) FILTER (WHERE last_public_from = 'shop')::int AS waiting,
         count(*)::int AS open,
         min(last_shop_at) FILTER (WHERE last_public_from = 'shop') AS oldest_waiting_at
         FROM support_request WHERE status = 'open' AND deleted_at IS NULL${
           tenantId === null ? "" : " AND tenant_id = ?"
         }`,
      tenantId === null ? [] : [tenantId]
    )
    return {
      unread: row?.unread ?? 0,
      waiting: row?.waiting ?? 0,
      open: row?.open ?? 0,
      oldest_waiting_at: row?.oldest_waiting_at ?? null,
    }
  }
}
