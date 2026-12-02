import type { ReturnReason } from "../../modules/return-requests/states"
import type { RemoteId } from "./types"

/**
 * Returns asked on a marketplace (T-P8; docs/entegrasyonlar/pazaryeri-
 * standardi.md §2 `fetchClaims`/`decideClaim`, pazaryeri.md §3). A claim is
 * the buyer's return of one or more units of an order; the shop approves
 * or rejects it on the marketplace, and the marketplace pays the buyer
 * back (adr/0092 §2): ours only records it.
 */

/** A claim's status in the shared words; the marketplace's own word stays beside it. */
export const CLAIM_STAGES = [
  // Asked, the parcel not with the shop yet: nothing to decide
  "created",
  // With the shop: approve or reject (Trendyol accepts by itself after 48 hours)
  "waiting",
  "accepted",
  "rejected",
  // Sent to the marketplace's own analysis after a rejection
  "in_analysis",
  "cancelled",
  "unknown",
] as const
export type ClaimStage = (typeof CLAIM_STAGES)[number]

/** The seller cancels these (Trendyol `unsupplied` reasons; ids in the adapter). */
export const SELLER_CANCEL_REASONS = [
  "out_of_stock",
  "defective",
  "price_error",
  "integration_error",
  "bulk_purchase",
  "force_majeure",
] as const
export type SellerCancelReason = (typeof SELLER_CANCEL_REASONS)[number]

export interface RemoteClaimItem {
  remoteItemId: RemoteId
  /** The order line the unit came from (`marketplace_order_line.remote_line_id`). */
  remoteLineId: RemoteId
  stage: ClaimStage
  remoteStatus: string
  /** The marketplace's own reason, kept as it came (the report keeps the channel's reason). */
  reasonCode: string | null
  reasonName: string | null
  reason: ReturnReason
  /** The buyer's words: shown to the shop, never logged. */
  customerNote: string | null
  autoAccepted: boolean
}

export interface RemoteClaim {
  remoteClaimId: RemoteId
  remoteOrderNumber: RemoteId
  claimedAt: Date
  updatedAt: Date | null
  items: RemoteClaimItem[]
}

export type ClaimDecision =
  | { kind: "approve"; itemIds: RemoteId[] }
  | { kind: "reject"; itemIds: RemoteId[]; reasonId: string; description: string }

/** A rejection reason as the marketplace lists it. */
export interface ClaimRejectReason {
  id: string
  name: string
}

/** The claim as a whole: one item waiting makes it waiting; all alike, their stage. */
export function claimStageOf(items: readonly { stage: ClaimStage }[]): ClaimStage {
  if (items.length === 0) {
    return "unknown"
  }
  for (const stage of ["waiting", "in_analysis", "created"] as const) {
    if (items.some((item) => item.stage === stage)) {
      return stage
    }
  }
  if (items.some((item) => item.stage === "accepted")) {
    return "accepted"
  }
  if (items.some((item) => item.stage === "rejected")) {
    return "rejected"
  }
  return items.every((item) => item.stage === "cancelled") ? "cancelled" : "unknown"
}

/** Trendyol accepts a claim left waiting this long by itself (`autoAccepted`). */
export const CLAIM_AUTO_ACCEPT_MS = 48 * 60 * 60 * 1000
/** The bell rings once in the last hours before it does. */
export const CLAIM_DEADLINE_WARN_MS = 12 * 60 * 60 * 1000

/** A rejection's description as the marketplace takes it (Trendyol ≤ 500 characters). */
export const CLAIM_REJECT_TEXT_MAX = 500
