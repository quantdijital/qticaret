import type { ClaimStage, RemoteClaim } from "../../lib/marketplaces/claims"
import { CLAIM_AUTO_ACCEPT_MS, claimStageOf } from "../../lib/marketplaces/claims"
import type { ReturnReason } from "../../modules/return-requests/states"

/**
 * A claim row's shape and its moves (T-P8). Pure: the sync, the panel and
 * the tests share it.
 */

export const CLAIM_STATUSES = [
  "created",
  "waiting",
  "approving",
  "rejecting",
  "approved",
  "rejected",
  "in_analysis",
  "closed",
] as const
export type ClaimStatus = (typeof CLAIM_STATUSES)[number]

/** The rows read again by their id each run: not final on the marketplace yet. */
export const OPEN_CLAIM_STATUSES: readonly ClaimStatus[] = [
  "created",
  "waiting",
  "approving",
  "rejecting",
  "in_analysis",
]

export interface ClaimItemRow {
  remote_item_id: string
  remote_line_id: string
  line_item_id: string | null
  stage: ClaimStage
  remote_status: string
  reason_code: string | null
  reason_name: string | null
  reason: ReturnReason
  customer_note: string | null
  auto_accepted: boolean
}

export interface ClaimRow {
  id: string
  remote_claim_id: string
  remote_order_number: string
  marketplace_order_id: string | null
  order_id: string | null
  status: ClaimStatus
  remote_status: string
  items: ClaimItemRow[]
  claimed_at: Date | string
  waiting_since: Date | string | null
  deadline_at: Date | string | null
  deadline_alerted_at: Date | string | null
  auto_accepted: boolean
  restock: boolean
  reject_reason_id: string | null
  reject_text: string | null
  decided_by: string | null
  decided_at: Date | string | null
  decision_attempts: number
  decision_retry_after: Date | string | null
  decision_error: string | null
  decision_sent_at: Date | string | null
  record_state: string | null
  record_attempts: number
  record_retry_after: Date | string | null
  record_error: string | null
  return_request_id: string | null
  erased_at: Date | string | null
}

export const CLAIM_FIELDS = [
  "id",
  "remote_claim_id",
  "remote_order_number",
  "marketplace_order_id",
  "order_id",
  "status",
  "remote_status",
  "items",
  "claimed_at",
  "waiting_since",
  "deadline_at",
  "deadline_alerted_at",
  "auto_accepted",
  "restock",
  "reject_reason_id",
  "reject_text",
  "decided_by",
  "decided_at",
  "decision_attempts",
  "decision_retry_after",
  "decision_error",
  "decision_sent_at",
  "record_state",
  "record_attempts",
  "record_retry_after",
  "record_error",
  "return_request_id",
  "erased_at",
] as const

/**
 * Our status after the marketplace's stage. A decision the shop made and
 * the job has not seen through stays while the marketplace still waits;
 * a stage we do not know moves nothing.
 */
export function nextClaimStatus(current: ClaimStatus | null, stage: ClaimStage): ClaimStatus {
  const deciding = current === "approving" || current === "rejecting"
  switch (stage) {
    case "waiting":
      return deciding ? current : "waiting"
    case "created":
      return deciding ? current : "created"
    case "accepted":
      return "approved"
    case "rejected":
      return "rejected"
    case "in_analysis":
      return "in_analysis"
    case "cancelled":
      return "closed"
    case "unknown":
    default:
      return current ?? "created"
  }
}

/** The claim's units as the row keeps them, each bound to its Medusa line when known. */
export function claimItemsOf(
  claim: RemoteClaim,
  lineItems: ReadonlyMap<string, string>
): ClaimItemRow[] {
  return claim.items.map((item) => ({
    remote_item_id: item.remoteItemId,
    remote_line_id: item.remoteLineId,
    line_item_id: lineItems.get(item.remoteLineId) ?? null,
    stage: item.stage,
    remote_status: item.remoteStatus,
    reason_code: item.reasonCode,
    reason_name: item.reasonName,
    reason: item.reason,
    customer_note: item.customerNote,
    auto_accepted: item.autoAccepted,
  }))
}

/** The units without the buyer's words: an erased buyer's claim (D6, security review O1). */
export function withoutBuyer(items: readonly ClaimItemRow[]): ClaimItemRow[] {
  return items.map((item) => ({ ...item, customer_note: null }))
}

/** What the sync writes from the marketplace's claim; the status move is apart (conditional). */
export function claimRemoteFields(
  claim: RemoteClaim,
  items: ClaimItemRow[],
  current: Pick<ClaimRow, "waiting_since"> | null,
  at: Date
) {
  const stage = claimStageOf(claim.items)
  const since = current?.waiting_since
    ? new Date(current.waiting_since)
    : stage === "waiting"
      ? (claim.updatedAt ?? at)
      : null
  return {
    stage,
    fields: {
      remote_status: claim.items.map((item) => item.remoteStatus).find(Boolean) ?? "",
      items: items as unknown as Record<string, unknown>,
      remote_updated_at: claim.updatedAt,
      waiting_since: since,
      deadline_at: since ? new Date(since.getTime() + CLAIM_AUTO_ACCEPT_MS) : null,
      auto_accepted: claim.items.some((item) => item.autoAccepted),
    },
  }
}

/** The units of each Medusa line a recorded return takes: accepted and bound ones. */
export function returnLinesOf(
  items: readonly ClaimItemRow[]
): { line_item_id: string; quantity: number }[] {
  const out = new Map<string, number>()
  for (const item of items) {
    if (item.line_item_id && item.stage === "accepted") {
      out.set(item.line_item_id, (out.get(item.line_item_id) ?? 0) + 1)
    }
  }
  return [...out].map(([line_item_id, quantity]) => ({ line_item_id, quantity }))
}

/** Back-off for a decision or a record: 2 min doubling, at most an hour. */
export function claimRetryAfter(attempts: number, at: Date): Date {
  const minutes = Math.min(2 ** Math.min(attempts, 6), 60)
  return new Date(at.getTime() + minutes * 60_000)
}

export const MAX_CLAIM_ATTEMPTS = 5
