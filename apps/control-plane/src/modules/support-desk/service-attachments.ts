import type { Context } from "@medusajs/framework/types"
import { InjectManager, InjectTransactionManager, MedusaContext } from "@medusajs/framework/utils"
import {
  attachmentForShop,
  attachmentForStaff,
  attachmentsOfMessages,
  dropExpired,
  insertPending,
} from "./attachments"
import type { AttachmentData, AttachmentRow, PendingInput } from "./attachments"
import { SupportDeskReads } from "./service-reads"
import type { Executor } from "./sql"

const reader = (context: Context) => context.manager as Executor
const writer = (context: Context) => context.transactionManager as Executor

/**
 * The support desk's images (adr/0061 Ek "Destek talepleri", 2026-12-01):
 * a cleaned upload kept as pending, its undo, and the reads. Binding one
 * to its message happens in the message's own transaction (service.ts).
 */
export class SupportDeskAttachments extends SupportDeskReads {
  /** A cleaned image kept as its uploader's pending one; 409 past their pending limit. */
  @InjectTransactionManager()
  async addPendingAttachment(
    input: PendingInput,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<AttachmentRow> {
    return await insertPending(writer(sharedContext), input)
  }

  /** Undo: a pending image taken back (a sent one stays with its message). */
  @InjectTransactionManager()
  async dropPendingAttachment(id: string, @MedusaContext() sharedContext: Context = {}) {
    await writer(sharedContext).execute(
      `DELETE FROM support_attachment WHERE id = ? AND message_id IS NULL`,
      [id]
    )
  }

  /** Pending images past their day dropped (the hourly job); how many. */
  @InjectTransactionManager()
  async dropExpiredPending(now: Date, @MedusaContext() sharedContext: Context = {}) {
    return await dropExpired(writer(sharedContext), now)
  }

  /** These messages' images, without their bytes. */
  @InjectManager()
  async attachmentsOf(
    messageIds: readonly string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<AttachmentRow[]> {
    return await attachmentsOfMessages(reader(sharedContext), messageIds)
  }

  /** One image the shop may see, with its bytes; null for any other. */
  @InjectManager()
  async attachmentForShop(
    input: { tenantId: string; requestId: string; id: string },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<AttachmentData | null> {
    return await attachmentForShop(reader(sharedContext), input)
  }

  /** One sent image of a request for staff, with its bytes; null for any other. */
  @InjectManager()
  async attachmentForStaff(
    input: { requestId: string; id: string },
    @MedusaContext() sharedContext: Context = {}
  ): Promise<AttachmentData | null> {
    return await attachmentForStaff(reader(sharedContext), input)
  }
}
