import { MedusaError, generateEntityId } from "@medusajs/framework/utils"
import {
  SUPPORT_ATTACHMENTS_PER_REQUEST,
  SUPPORT_ATTACHMENT_BYTES_PER_REQUEST,
  SUPPORT_PENDING_ATTACHMENTS_MAX,
  SUPPORT_PENDING_ATTACHMENT_TTL_MS,
} from "@qticaret/types/control-plane"
import type { SupportImageType } from "@qticaret/types/control-plane"
import { rowsOf } from "./sql"
import type { Executor, Side } from "./sql"

/**
 * The support desk's images (adr/0061 Ek "Destek talepleri", 2026-12-01):
 * the statements the module's transactions run. An image's bytes are read
 * only by the two serving reads, each bound to who may see it.
 */

/** An image as a thread lists it: never its bytes. */
export interface AttachmentRow {
  id: string
  message_id: string | null
  request_id: string | null
  mime_type: SupportImageType
  size: number
  width: number
  height: number
}

/** An image as served: its bytes with it. */
export type AttachmentData = AttachmentRow & { data: Buffer }

export const ATTACHMENT_COLUMNS = `id, message_id, request_id, mime_type, size, width, height`

const prefixed = (alias: string) =>
  ATTACHMENT_COLUMNS.split(",")
    .map((column) => `${alias}.${column.trim()}`)
    .join(", ")

const conflict = (key: string) => new MedusaError(MedusaError.Types.CONFLICT, key)

/** Who uploads: the shop (its own id) or a staff member (their user id). */
export interface Uploader {
  side: Side
  uploaderId: string
}

/** Pending images past their day, everyone's: how many went. */
export async function dropExpired(db: Executor, now: Date | string): Promise<number> {
  const rows = await rowsOf<{ id: string }>(
    db,
    `DELETE FROM support_attachment WHERE message_id IS NULL AND created_at < ? RETURNING id`,
    [new Date(new Date(now).getTime() - SUPPORT_PENDING_ATTACHMENT_TTL_MS)]
  )
  return rows.length
}

export interface PendingInput extends Uploader {
  tenantId: string
  /** The request a staff member uploads on; null for a shop's (a new request has none yet). */
  requestId: string | null
  mimeType: SupportImageType
  width: number
  height: number
  data: Buffer
  now: Date
}

/**
 * A cleaned image kept as pending, its uploader's at most
 * `SUPPORT_PENDING_ATTACHMENTS_MAX` at once (409
 * `support.attachments_pending_full`), counted under a lock per uploader.
 * Pending images past their day go first, everyone's.
 */
export async function insertPending(db: Executor, input: PendingInput): Promise<AttachmentRow> {
  await db.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [
    `support_upload:${input.side}:${input.uploaderId}`,
  ])
  await dropExpired(db, input.now)
  const [pending] = await rowsOf<{ count: number }>(
    db,
    `SELECT count(*)::int AS count FROM support_attachment
      WHERE side = ? AND uploader_id = ? AND message_id IS NULL AND deleted_at IS NULL`,
    [input.side, input.uploaderId]
  )
  if ((pending?.count ?? 0) >= SUPPORT_PENDING_ATTACHMENTS_MAX) {
    throw conflict("support.attachments_pending_full")
  }
  const [row] = await rowsOf<AttachmentRow>(
    db,
    `INSERT INTO support_attachment
       (id, tenant_id, request_id, message_id, side, uploader_id, mime_type, size, width, height,
        data, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING ${ATTACHMENT_COLUMNS}`,
    [
      generateEntityId(undefined, "supatt"),
      input.tenantId,
      input.requestId,
      input.side,
      input.uploaderId,
      input.mimeType,
      input.data.length,
      input.width,
      input.height,
      input.data,
      input.now,
      input.now,
    ]
  )
  if (!row) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "support.unavailable")
  }
  return row
}

export interface BindInput extends Uploader {
  ids: readonly string[]
  /** The request's shop: an image of another shop's is never found. */
  tenantId: string
  requestId: string
  messageId: string
  now: Date
}

/**
 * The message's images: each must be its sender's own pending upload, of
 * this shop, on no other request, and still within its day (400
 * `support.attachment_unknown` otherwise; none is bound). The request's
 * images together stay within their count and bytes (409
 * `support.attachments_full`; the transaction takes the message back too).
 */
export async function bindAttachments(db: Executor, input: BindInput): Promise<void> {
  if (input.ids.length === 0) {
    return
  }
  const marks = input.ids.map(() => "?").join(", ")
  const bound = await rowsOf<{ id: string }>(
    db,
    `UPDATE support_attachment SET request_id = ?, message_id = ?, updated_at = ?
      WHERE id IN (${marks}) AND message_id IS NULL AND deleted_at IS NULL
        AND tenant_id = ? AND side = ? AND uploader_id = ?
        AND (request_id IS NULL OR request_id = ?) AND created_at >= ?
      RETURNING id`,
    [
      input.requestId,
      input.messageId,
      input.now,
      ...input.ids,
      input.tenantId,
      input.side,
      input.uploaderId,
      input.requestId,
      new Date(new Date(input.now).getTime() - SUPPORT_PENDING_ATTACHMENT_TTL_MS),
    ]
  )
  if (bound.length !== input.ids.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "support.attachment_unknown")
  }
  // bigint: the driver answers it as text
  const [total] = await rowsOf<{ count: number; bytes: number | string }>(
    db,
    `SELECT count(*)::int AS count, coalesce(sum(size), 0)::bigint AS bytes
       FROM support_attachment
      WHERE request_id = ? AND message_id IS NOT NULL AND deleted_at IS NULL`,
    [input.requestId]
  )
  if (
    (total?.count ?? 0) > SUPPORT_ATTACHMENTS_PER_REQUEST ||
    Number(total?.bytes ?? 0) > SUPPORT_ATTACHMENT_BYTES_PER_REQUEST
  ) {
    throw conflict("support.attachments_full")
  }
}

/** The images of these messages, oldest first, without their bytes. */
export async function attachmentsOfMessages(
  db: Executor,
  messageIds: readonly string[]
): Promise<AttachmentRow[]> {
  if (messageIds.length === 0) {
    return []
  }
  return await rowsOf<AttachmentRow>(
    db,
    `SELECT ${ATTACHMENT_COLUMNS} FROM support_attachment
      WHERE message_id IN (${messageIds.map(() => "?").join(", ")}) AND deleted_at IS NULL
      ORDER BY created_at ASC, id ASC`,
    [...messageIds]
  )
}

/**
 * One image for the shop: on one of its own requests, carried by a public
 * message (an internal note's never), sent (a pending one never). Null for
 * anything else, another shop's included.
 */
export async function attachmentForShop(
  db: Executor,
  input: { tenantId: string; requestId: string; id: string }
): Promise<AttachmentData | null> {
  const [row] = await rowsOf<AttachmentData>(
    db,
    `SELECT ${prefixed("a")}, a.data
       FROM support_attachment a
       JOIN support_message m ON m.id = a.message_id AND m.deleted_at IS NULL AND m.internal = false
       JOIN support_request r ON r.id = m.request_id AND r.deleted_at IS NULL
      WHERE a.id = ? AND a.request_id = ? AND r.id = ? AND r.tenant_id = ?
        AND a.deleted_at IS NULL`,
    [input.id, input.requestId, input.requestId, input.tenantId]
  )
  return row ?? null
}

/** One sent image of the request for staff (notes' too), or null. */
export async function attachmentForStaff(
  db: Executor,
  input: { requestId: string; id: string }
): Promise<AttachmentData | null> {
  const [row] = await rowsOf<AttachmentData>(
    db,
    `SELECT ${prefixed("a")}, a.data
       FROM support_attachment a
       JOIN support_message m ON m.id = a.message_id AND m.deleted_at IS NULL
       JOIN support_request r ON r.id = m.request_id AND r.deleted_at IS NULL
      WHERE a.id = ? AND a.request_id = ? AND r.id = ? AND a.deleted_at IS NULL`,
    [input.id, input.requestId, input.requestId]
  )
  return row ?? null
}
