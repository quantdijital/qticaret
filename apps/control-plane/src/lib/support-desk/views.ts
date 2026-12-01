import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { codeSummary } from "@qticaret/server-kit"
import { SUPPORT_AUTHOR_NAME_MAX, supportStateOf } from "@qticaret/types/control-plane"
import type {
  SupportAttachment,
  SupportMessage,
  SupportSummary,
} from "@qticaret/types/control-plane"
import { CP_AUDIT_MODULE } from "../../modules/cp-audit"
import type CpAuditModuleService from "../../modules/cp-audit/service"
import type { AttachmentRow } from "../../modules/support-desk/attachments"
import type { ShopRequestRow } from "../../modules/support-desk/service-reads"
import { iso, isoOrNull } from "../../modules/support-desk/sql"
import type { SupportMessageRow, SupportRequestRow } from "../../modules/support-desk/sql"
import { supportDeskIn, tenantsIn } from "../../workflows/modules"

type Container = Pick<MedusaContainer, "resolve">

/** What the shop's panel shows of a request (the contract's summary). */
export const shopSummary = (row: ShopRequestRow): SupportSummary => ({
  id: row.id,
  number: row.number,
  subject: row.subject,
  category: row.category,
  state: supportStateOf(row),
  created_at: iso(row.created_at),
  last_message_at: iso(row.last_message_at),
  unread: row.unread,
})

/** An image as a thread lists it: never its bytes. */
export const attachmentView = (row: AttachmentRow): SupportAttachment => ({
  id: row.id,
  mime_type: row.mime_type,
  width: row.width,
  height: row.height,
  size: row.size,
})

/** The images of these messages, by message (oldest first). */
export async function attachmentsByMessage(
  container: Container,
  messages: readonly SupportMessageRow[]
): Promise<Map<string, SupportAttachment[]>> {
  const rows = await supportDeskIn(container).attachmentsOf(messages.map((one) => one.id))
  const byMessage = new Map<string, SupportAttachment[]>()
  for (const row of rows) {
    if (row.message_id) {
      byMessage.set(row.message_id, [...(byMessage.get(row.message_id) ?? []), attachmentView(row)])
    }
  }
  return byMessage
}

/** A public message as the shop reads it; an internal note never reaches here. */
export const shopMessage = (
  row: SupportMessageRow,
  attachments: SupportAttachment[] = []
): SupportMessage => ({
  id: row.id,
  from: row.side,
  author_name: row.author_name,
  body: row.body,
  created_at: iso(row.created_at),
  attachments,
})

/** A staff member without a name, wherever they are named: never their e-mail. */
export const STAFF_FALLBACK = "Platform desteği"

/** The first value that is not empty. */
export const firstOf = (...values: (string | undefined)[]): string =>
  values.find((value) => value !== undefined && value !== "") ?? ""

/** One plain line: control and invisible format characters out, the contract's bound. */
const plainLine = (value: string): string =>
  value
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SUPPORT_AUTHOR_NAME_MAX)

/** Staff members' names by user id (their e-mail is never read: review L1). */
export async function staffNames(
  container: Container,
  ids: readonly string[]
): Promise<Map<string, { name: string }>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) {
    return new Map()
  }
  const users = await container
    .resolve(Modules.USER)
    .listUsers({ id: unique }, { select: ["id", "first_name", "last_name"], take: unique.length })
  return new Map(
    users.map((user) => [
      user.id,
      {
        name: plainLine([user.first_name, user.last_name].filter(Boolean).join(" ")),
      },
    ])
  )
}

/**
 * The name the shop sees on a staff answer: the member's own name, never
 * their e-mail; "Platform desteği" for a member without one.
 */
export async function publicStaffName(container: Container, userId: string): Promise<string> {
  const known = (await staffNames(container, [userId])).get(userId)
  return firstOf(known?.name, STAFF_FALLBACK)
}

export interface CpSupportRow {
  id: string
  number: number
  tenant: { id: string; name: string; slug: string }
  subject: string
  category: SupportRequestRow["category"]
  state: ReturnType<typeof supportStateOf>
  assignee: { id: string; name: string } | null
  opened_by_name: string
  created_at: string
  last_message_at: string
  closed_at: string | null
  /** The shop wrote since staff last read it. */
  unread: boolean
  message_count: number
}

export interface CpSupportMessage {
  id: string
  from: "shop" | "staff"
  internal: boolean
  author_name: string
  body: string
  created_at: string
  attachments: SupportAttachment[]
}

/** Staff's rows: each with its shop's name and its assignee's. */
export async function staffRows(
  container: Container,
  rows: readonly SupportRequestRow[]
): Promise<CpSupportRow[]> {
  const tenantIds = [...new Set(rows.map((row) => row.tenant_id))]
  const tenants =
    tenantIds.length === 0
      ? []
      : await tenantsIn(container).listTenants(
          { id: tenantIds },
          { select: ["id", "name", "slug"], take: tenantIds.length, withDeleted: true }
        )
  const shops = new Map(tenants.map((tenant) => [tenant.id, tenant]))
  const names = await staffNames(
    container,
    rows.flatMap((row) => (row.assignee_id ? [row.assignee_id] : []))
  )
  return rows.map((row) => {
    const shop = shops.get(row.tenant_id)
    const assignee = row.assignee_id ? names.get(row.assignee_id) : undefined
    const read = row.staff_read_at ? new Date(row.staff_read_at).getTime() : 0
    return {
      id: row.id,
      number: row.number,
      tenant: { id: row.tenant_id, name: shop?.name ?? row.tenant_id, slug: shop?.slug ?? "" },
      subject: row.subject,
      category: row.category,
      state: supportStateOf(row),
      assignee: row.assignee_id
        ? { id: row.assignee_id, name: firstOf(assignee?.name, STAFF_FALLBACK) }
        : null,
      opened_by_name: row.opened_by_name,
      created_at: iso(row.created_at),
      last_message_at: iso(row.last_message_at),
      closed_at: isoOrNull(row.closed_at),
      unread: new Date(row.last_shop_at).getTime() > read,
      message_count: row.message_count,
    }
  })
}

export async function staffRow(container: Container, row: SupportRequestRow) {
  const [view] = await staffRows(container, [row])
  if (!view) {
    throw new Error("support row not drawn")
  }
  return view
}

export const staffMessage = (
  row: SupportMessageRow,
  attachments: SupportAttachment[] = []
): CpSupportMessage => ({
  id: row.id,
  from: row.side,
  internal: row.internal,
  author_name: row.author_name,
  body: row.body,
  created_at: iso(row.created_at),
  attachments,
})

/**
 * A shop's change to its requests in the audit log (the staff's own are
 * recorded by the route table's middleware): what and on which request,
 * never the words. A row that cannot be written is logged, the change kept.
 */
export async function auditShopAction(
  container: Container,
  input: { tenantId: string; action: string; requestId: string; userId: string; extra?: object }
): Promise<void> {
  try {
    await container.resolve<CpAuditModuleService>(CP_AUDIT_MODULE).record({
      kind: "mutation",
      action: input.action,
      actor_type: "tenant",
      actor_id: input.tenantId,
      resource_type: "support_request",
      resource_id: input.requestId,
      changes: { shop_user: input.userId, ...input.extra },
    })
  } catch (error) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .error(
        `cp.audit_write_failed ${JSON.stringify({ action: input.action, request_id: input.requestId, err: codeSummary(error) })}`
      )
  }
}
