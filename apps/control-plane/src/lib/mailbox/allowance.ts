import type { MailboxSuspendReason } from "@qticaret/types/control-plane"

/**
 * A shop's mailboxes kept within its allowance (docs/27 M7 kalan 7): a
 * paid request for more cancelled takes its places off; mailboxes past the
 * allowance are never deleted, the NEWEST are suspended (`over_quota`)
 * and work again, oldest first, once the allowance grows (a new payment)
 * or the owner deletes others. The oldest mailboxes are the ones kept:
 * the first an owner made are the ones in use. Rows still being made or a
 * failed make's leftover hold their place first (they cannot be stopped).
 * A mailbox suspended for the shop (`tenant`) and past the allowance is
 * relabelled `over_quota`, so a reopened shop does not let it go; one
 * staff stopped stays as it is. Pure: `tenant-sync.ts` carries it out.
 */

export interface FitRow {
  id: string
  status: "creating" | "active" | "suspended" | "orphan"
  suspended_reason: MailboxSuspendReason | null
  created_at: Date | string
}

export type FitMove =
  /** Stopped at the provider, then `suspended` for `over_quota`. */
  | { kind: "suspend"; id: string }
  /** Working again at the provider, then `active`. */
  | { kind: "open"; id: string }
  /** Only the row's reason changes (it stays stopped at the provider). */
  | { kind: "relabel"; id: string; reason: MailboxSuspendReason }

const time = (value: Date | string): number => new Date(value).getTime()

export function planAllowanceFit(
  rows: readonly FitRow[],
  allowance: number,
  serves: boolean
): FitMove[] {
  const holding = rows.filter((row) => row.status === "creating" || row.status === "orphan")
  const ordered = rows
    .filter((row) => row.status === "active" || row.status === "suspended")
    .sort((a, b) => time(a.created_at) - time(b.created_at) || (a.id < b.id ? -1 : 1))
  const keep = Math.max(0, allowance - holding.length)
  const moves: FitMove[] = []
  ordered.forEach((row, index) => {
    const over = row.status === "suspended" && row.suspended_reason === "over_quota"
    if (index < keep) {
      if (over) {
        // Within the allowance again: back, or held for the shop while it is not served
        moves.push(
          serves ? { kind: "open", id: row.id } : { kind: "relabel", id: row.id, reason: "tenant" }
        )
      }
      return
    }
    if (row.status === "active") {
      moves.push({ kind: "suspend", id: row.id })
    } else if (row.suspended_reason === "tenant" || row.suspended_reason === null) {
      moves.push({ kind: "relabel", id: row.id, reason: "over_quota" })
    }
  })
  return moves
}
