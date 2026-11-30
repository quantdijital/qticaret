import type { MedusaContainer } from "@medusajs/framework/types"
import { monthlyGrantOf } from "../ai-credits/rollover"
import { emailSendingIn, mailboxIn } from "../../workflows/modules"
import type { MailboxState } from "./manage"
import type { MailboxSuspendReason } from "@qticaret/types/control-plane"

type Container = Pick<MedusaContainer, "resolve">

export interface DomainRow {
  id: string
  domain: string
  mx_state: "ours" | "forwarding" | "missing" | "other" | "unknown"
  mx_checked_at: Date | null
}

export interface AccountRow {
  id: string
  domain: string
  local_part: string
  status: "creating" | "active" | "suspended" | "orphan"
  suspended_reason?: MailboxSuspendReason | null
  quota_mb: number
  created_at: Date
}

export interface LoadedMailboxes {
  state: MailboxState
  domainRow: DomainRow | null
  accounts: AccountRow[]
  pendingOrder: { count: number; requested_at: Date } | null
}

/**
 * Everything a shop's mailbox change or view reads (docs/27 M7): its
 * verified sender's domain (M1), its mailbox domain and mailboxes, the
 * package's places (`mailboxes_included`) and the paid extras, a pending
 * request, and whether its forwarding (M6) is on.
 */
export async function loadMailboxes(
  container: Container,
  tenantId: string,
  now: Date = new Date()
): Promise<LoadedMailboxes> {
  const mailboxes = mailboxIn(container)
  const [senders, domains, accounts, pending, included, extra, forwardingOn] = await Promise.all([
    emailSendingIn(container).listEmailSenders({ tenant_id: tenantId }, { take: 1 }),
    mailboxes.listMailboxDomains({ tenant_id: tenantId }, { take: 1 }),
    mailboxes.listMailboxAccounts(
      { tenant_id: tenantId },
      { order: { created_at: "ASC" }, take: 200 }
    ),
    mailboxes.listMailboxOrders({ tenant_id: tenantId, status: "pending" }, { take: 1 }),
    monthlyGrantOf(container, tenantId, now, "mailboxes_included"),
    mailboxes.paidExtra(tenantId),
    mailboxes.forwardingEnabled(tenantId),
  ])
  const sender = senders[0]
  const domainRow = (domains[0] as DomainRow | undefined) ?? null
  const rows = accounts as unknown as AccountRow[]
  const order = pending[0]
  return {
    state: {
      domain: sender?.domain ?? null,
      senderReady: sender?.status === "verified",
      enabled: domainRow ? { id: domainRow.id, domain: domainRow.domain } : null,
      forwardingOn,
      included,
      extra,
      accounts: rows.map((row) => ({ id: row.id, localPart: row.local_part, status: row.status })),
      pendingOrder: Boolean(order),
    },
    domainRow,
    accounts: rows,
    pendingOrder: order ? { count: order.count, requested_at: order.requested_at } : null,
  }
}
