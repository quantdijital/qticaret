import type { MedusaContainer } from "@medusajs/framework/types"
import { MAILBOX_HARD_MAX } from "@qticaret/types/control-plane"
import { mailboxIn } from "../../workflows/modules"
import type { MailboxProvider } from "./provider"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A make that died or failed half way (security review O1): its row is
 * `creating` long past its time or `orphan`, and the provider may still
 * hold the mailbox, with its login and its sending. Each is deleted at
 * the provider first ("not found" is done) and only then its row; one
 * the provider will not delete keeps its row (and its place), `orphan`,
 * for the next try. Never throws: a change goes on, the leftover waits.
 */
export async function clearLeftoverMailboxes(
  container: Container,
  provider: MailboxProvider,
  tenantId: string,
  now: Date = new Date()
): Promise<{ cleared: number; kept: number }> {
  const mailboxes = mailboxIn(container)
  const rows = await mailboxes.leftoverMailboxes({ tenantId, now, take: MAILBOX_HARD_MAX + 50 })
  let cleared = 0
  let kept = 0
  for (const row of rows) {
    try {
      await provider.deleteMailbox(`${row.local_part}@${row.domain}`)
    } catch {
      kept += 1
      if (row.status !== "orphan") {
        await mailboxes.updateMailboxAccounts({ id: row.id, status: "orphan" })
      }
      continue
    }
    await mailboxes.deleteMailboxAccounts(row.id)
    cleared += 1
  }
  return { cleared, kept }
}

// The provider refused the make itself: nothing was made there
const NOTHING_MADE = new Set(["exists", "weak_password", "not_found"])

/**
 * A make that failed (O1), before its error goes on: unless the provider
 * refused the make itself (`NOTHING_MADE`; an `exists` is someone else's
 * mailbox, never deleted), the mailbox may be there half made (its
 * sending limit not set, or no answer): it is deleted at the provider;
 * if the provider will not, the row becomes `orphan` (the reserve's
 * compensation keeps an orphan row), so the mailbox is never left there
 * with no row of ours.
 */
export async function takeBackFailedMake(
  container: Container,
  provider: MailboxProvider,
  row: { id: string; address: string },
  code: string | null
): Promise<"none" | "deleted" | "orphan"> {
  if (code !== null && NOTHING_MADE.has(code)) {
    return "none"
  }
  try {
    await provider.deleteMailbox(row.address)
  } catch {
    await mailboxIn(container).updateMailboxAccounts({ id: row.id, status: "orphan" })
    return "orphan"
  }
  return "deleted"
}
