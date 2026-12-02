import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { listingsKeyOf } from "@/features/marketplaces/listings-api"
import { sdk } from "@/lib/sdk"

/** A claim's status on our side (T-P8; the backend's `CLAIM_STATUSES`). */
export type ClaimStatus =
  | "created"
  | "waiting"
  | "approving"
  | "rejecting"
  | "approved"
  | "rejected"
  | "in_analysis"
  | "closed"

export interface ClaimItem {
  remote_item_id: string
  line_item_id: string | null
  /** The unit's product and variant name from its order line; null while unbound. */
  product_title?: string | null
  variant_title?: string | null
  stage: string
  remote_status: string
  reason: string
  /** The marketplace's own reason, as it came. */
  reason_name: string | null
  /** The buyer's words; null for a read-only member. */
  customer_note: string | null
}

export interface MarketplaceClaim {
  id: string
  remote_claim_id: string
  remote_order_number: string
  order_id: string | null
  status: ClaimStatus
  remote_status: string
  claimed_at: string | null
  deadline_at: string | null
  auto_accepted: boolean
  restock: boolean | null
  decided_at: string | null
  decision_error: string | null
  record_state: string | null
  record_error: string | null
  return_request_id: string | null
  items: ClaimItem[]
}

export const CLAIM_FILTERS = ["open", "decided"] as const
export type ClaimFilter = (typeof CLAIM_FILTERS)[number]

export const CLAIMS_PAGE_SIZE = 50

/** The marketplace accepts by itself after 48 hours; the last 12 are shown red. */
export const CLAIM_URGENT_MS = 12 * 60 * 60 * 1000
/** A rejection's text as the marketplace takes it. */
export const CLAIM_REJECT_TEXT_MAX = 500

const rootOf = (channel: MarketplaceChannel) => `/admin/marketplaces/${channel}/claims`
const keyOf = (channel: MarketplaceChannel) => [...listingsKeyOf(channel), "claims"] as const

export const claimsQuery = (channel: MarketplaceChannel, status: ClaimFilter, page: number) =>
  queryOptions({
    queryKey: [...keyOf(channel), status, page],
    queryFn: () =>
      sdk.client.fetch<{ claims: MarketplaceClaim[]; count: number }>(rootOf(channel), {
        query: { status, limit: CLAIMS_PAGE_SIZE, offset: page * CLAIMS_PAGE_SIZE },
      }),
    placeholderData: keepPreviousData,
  })

/** The marketplace's own rejection reasons, read when the reject dialog opens. */
export const claimReasonsQuery = (channel: MarketplaceChannel) =>
  queryOptions({
    queryKey: [...keyOf(channel), "reasons"],
    queryFn: async () =>
      (
        await sdk.client.fetch<{ reasons: { id: string; name: string }[] }>(
          `${rootOf(channel)}/reasons`
        )
      ).reasons,
    staleTime: 10 * 60 * 1000,
  })

export type ClaimDecisionBody =
  | { decision: "approve"; restock: boolean }
  | { decision: "reject"; reason_id: string; text: string }

/** Approve or reject; the claims job tells the marketplace (202). */
export function useDecideClaim(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { id: string; body: ClaimDecisionBody }) =>
      sdk.client.fetch<{ queued: boolean }>(
        `${rootOf(channel)}/${encodeURIComponent(input.id)}/decide`,
        { method: "POST", body: input.body }
      ),
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(channel) }),
  })
}

/** Time left before the marketplace accepts by itself; null when none runs. */
export function claimTimeLeft(
  claim: Pick<MarketplaceClaim, "status" | "deadline_at">,
  now: number
): { hours: number; minutes: number; urgent: boolean; over: boolean } | null {
  if (claim.status !== "waiting" || !claim.deadline_at) {
    return null
  }
  const left = new Date(claim.deadline_at).getTime() - now
  if (Number.isNaN(left)) {
    return null
  }
  const clamped = Math.max(0, left)
  return {
    hours: Math.floor(clamped / 3_600_000),
    minutes: Math.floor((clamped % 3_600_000) / 60_000),
    urgent: left < CLAIM_URGENT_MS,
    over: left <= 0,
  }
}
