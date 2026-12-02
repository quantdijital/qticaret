import { z } from "@medusajs/framework/zod"
import type { ReturnReason } from "../../../modules/return-requests/states"
import type {
  ClaimDecision,
  ClaimRejectReason,
  ClaimStage,
  RemoteClaim,
  RemoteClaimItem,
  SellerCancelReason,
} from "../claims"
import { CLAIM_REJECT_TEXT_MAX } from "../claims"
import type { RemoteId } from "../types"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"
import { rowsOf } from "./rows"

/**
 * Trendyol's claims and the seller's cancel (T-P8; pazaryeri.md §3,
 * developers.trendyol.com "İade Entegrasyonu", "Tedarik edememe bildirimi"):
 *
 * - `GET /order/sellers/{id}/claims` (`startDate`/`endDate` epoch ms,
 *   `page` from 0, `size`; one claim by `claimIds`);
 * - `PUT /order/sellers/{id}/claims/{claimId}/items/approve`
 *   (`claimLineItemIdList`);
 * - `POST /order/sellers/{id}/claims/{claimId}/issue` with
 *   `claimIssueReasonId`, `claimItemIdList` and `description` in the query
 *   (multipart, the file optional);
 * - `GET /order/claim-issue-reasons`;
 * - `PUT /order/sellers/{id}/shipment-packages/{packageId}/items/unsupplied`
 *   (`lines`, `reasonId`).
 *
 * Assumed from the document and to be confirmed on a real account (F16,
 * docs/25): the claims' window filters on the claim's date (a claim's later
 * change is read again by its id), at most two weeks a query; the reason
 * code to map is `customerClaimItemReason.id` (else `externalReasonId`);
 * the unsupplied reason ids (500 out of stock … 506 force majeure); the
 * answers of the writes are empty on success; a rejection without a file
 * is taken.
 */

const anything = z.unknown()
const idText = z.union([z.string().max(64), z.number()]).transform(String)

const claimItemSchema = z.object({
  id: idText,
  orderLineItemId: idText.nullish(),
  customerClaimItemReason: z
    .object({
      id: idText.nullish(),
      externalReasonId: idText.nullish(),
      name: z.string().max(300).nullish(),
      code: z.string().max(100).nullish(),
    })
    .nullish(),
  claimItemStatus: z.object({ name: z.string().max(60) }).nullish(),
  customerNote: z.string().max(2000).nullish(),
  autoAccepted: z.boolean().nullish(),
})

// A claim with no date at all is not taken (T-P8 follow-up): never dated "now" by us
const claimSchema = z
  .object({
    id: idText,
    orderNumber: idText,
    claimDate: z.number().nullish(),
    lastModifiedDate: z.number().nullish(),
    items: z
      .array(
        z.object({
          orderLine: z.object({ id: idText }),
          claimItems: z.array(claimItemSchema).max(500),
        })
      )
      .max(500),
  })
  .refine((claim) => typeof (claim.claimDate ?? claim.lastModifiedDate) === "number", {
    message: "a claim without a date",
  })

const claimsPageSchema = z.object({
  totalPages: z.number().nullish(),
  page: z.number().nullish(),
  content: z.array(claimSchema).max(500),
})

/** The window's page: rows checked one by one, an undated or odd one skipped and counted. */
const claimsWindowSchema = z.object({
  totalPages: z.number().nullish(),
  page: z.number().nullish(),
  content: z.array(z.unknown()).max(500),
})

const reasonsSchema = z.array(z.object({ id: idText, name: z.string().max(300) })).max(500)

type TrendyolClaim = z.infer<typeof claimSchema>

/** Trendyol's item status words in ours; one we do not know is `unknown` (nothing moves). */
const STAGES: Readonly<Record<string, ClaimStage>> = {
  Created: "created",
  WaitingInAction: "waiting",
  WaitingFraudCheck: "created",
  Accepted: "accepted",
  Rejected: "rejected",
  Unresolved: "in_analysis",
  InAnalysis: "in_analysis",
  Cancelled: "cancelled",
}

/** The buyer's reason codes in ours (entegrator-ozellikleri.md §7); any other is `other`. */
const REASONS: Readonly<Record<string, ReturnReason>> = {
  "301": "damaged",
  "351": "wrong_item",
  "651": "not_as_described",
  "2043": "not_as_described",
  "251": "changed_mind",
  "401": "changed_mind",
  "701": "changed_mind",
  "1651": "changed_mind",
  "2030": "changed_mind",
  "2042": "changed_mind",
  "501": "size_issue",
  "551": "size_issue",
  "451": "other",
}

/** The seller's cancel reasons' ids (F16). */
export const TRENDYOL_UNSUPPLIED_REASONS: Readonly<Record<SellerCancelReason, number>> = {
  out_of_stock: 500,
  defective: 501,
  price_error: 502,
  integration_error: 504,
  bulk_purchase: 505,
  force_majeure: 506,
}

export const TRENDYOL_CLAIM_WINDOW_MS = 14 * 24 * 60 * 60 * 1000
const PAGE_SIZE = 50
const MAX_PAGES = 200

export function remoteClaimOfTrendyol(claim: TrendyolClaim): RemoteClaim {
  const items: RemoteClaimItem[] = claim.items.flatMap((group) =>
    group.claimItems.map((item) => {
      const status = item.claimItemStatus?.name ?? ""
      const code =
        item.customerClaimItemReason?.id ?? item.customerClaimItemReason?.externalReasonId ?? null
      return {
        remoteItemId: item.id,
        remoteLineId: group.orderLine.id,
        stage: STAGES[status] ?? "unknown",
        remoteStatus: status,
        reasonCode: code,
        reasonName: item.customerClaimItemReason?.name ?? null,
        reason: (code ? REASONS[code] : undefined) ?? "other",
        customerNote: item.customerNote ?? null,
        autoAccepted: item.autoAccepted === true,
      }
    })
  )
  return {
    remoteClaimId: claim.id,
    remoteOrderNumber: claim.orderNumber,
    // The schema refuses a claim with neither date
    claimedAt: new Date(claim.claimDate ?? claim.lastModifiedDate ?? 0),
    updatedAt: claim.lastModifiedDate ? new Date(claim.lastModifiedDate) : null,
    items,
  }
}

const numeric = (id: RemoteId): number | string => (/^\d+$/.test(id) ? Number(id) : id)

const pageOf = (cursor: string | undefined): number => {
  if (cursor === undefined) {
    return 0
  }
  if (!/^\d{1,3}$/.test(cursor)) {
    throw new Error("trendyol: unknown claim cursor")
  }
  return Number(cursor)
}

export function trendyolClaims(api: TrendyolApi, credentials: TrendyolCredentials) {
  const base = ["order", "sellers", credentials.sellerId]

  async function fetchClaims(window: { since: Date; until: Date; cursor?: string }) {
    const page = pageOf(window.cursor)
    const start = window.since.getTime()
    const cut = window.until.getTime() - start > TRENDYOL_CLAIM_WINDOW_MS
    const end = cut ? start + TRENDYOL_CLAIM_WINDOW_MS : window.until.getTime()
    const body = await api.request(credentials, "orders", {
      method: "GET",
      path: [...base, "claims"],
      query: { startDate: start, endDate: end, page, size: PAGE_SIZE },
      schema: claimsWindowSchema,
    })
    const { rows, skipped } = rowsOf(claimSchema, body.content)
    const pages = body.totalPages ?? (body.content.length === PAGE_SIZE ? page + 2 : 1)
    const more = page + 1 < pages
    const next = more && page + 1 < MAX_PAGES ? String(page + 1) : undefined
    return {
      items: rows.map(remoteClaimOfTrendyol),
      skipped,
      ...(next ? { cursor: next } : {}),
      truncated: cut || (more && next === undefined),
    }
  }

  async function getClaim(claimId: RemoteId): Promise<RemoteClaim | null> {
    const body = await api.request(credentials, "orders", {
      method: "GET",
      path: [...base, "claims"],
      query: { claimIds: claimId, page: 0, size: PAGE_SIZE },
      schema: claimsPageSchema,
    })
    const found = body.content.find((claim) => claim.id === claimId)
    return found ? remoteClaimOfTrendyol(found) : null
  }

  async function decide(claimId: RemoteId, decision: ClaimDecision): Promise<void> {
    if (decision.itemIds.length === 0) {
      throw new Error("trendyol: a claim decision needs its items")
    }
    if (decision.kind === "approve") {
      await api.request(credentials, "claims_action", {
        method: "PUT",
        path: [...base, "claims", claimId, "items", "approve"],
        json: { claimLineItemIdList: decision.itemIds, params: {} },
        schema: anything,
      })
      return
    }
    await api.request(credentials, "claims_action", {
      method: "POST",
      path: [...base, "claims", claimId, "issue"],
      query: {
        claimIssueReasonId: decision.reasonId,
        claimItemIdList: decision.itemIds.join(","),
        description: decision.description.slice(0, CLAIM_REJECT_TEXT_MAX),
      },
      // The file is optional (sonra); the form carries nothing (F16)
      form: {},
      // A rejection sent twice is refused by Trendyol, not doubled; never repeated blindly
      idempotent: false,
      schema: anything,
    })
  }

  async function rejectReasons(): Promise<ClaimRejectReason[]> {
    return api.request(credentials, "orders", {
      method: "GET",
      path: ["order", "claim-issue-reasons"],
      schema: reasonsSchema,
    })
  }

  async function unsupplied(
    remotePackageId: RemoteId,
    lines: { remoteLineId: RemoteId; qty: number }[],
    reason: SellerCancelReason
  ): Promise<void> {
    if (lines.length === 0) {
      throw new Error("trendyol: a cancel needs its lines")
    }
    await api.request(credentials, "package_write", {
      method: "PUT",
      path: [...base, "shipment-packages", remotePackageId, "items", "unsupplied"],
      json: {
        lines: lines.map((line) => ({ lineId: numeric(line.remoteLineId), quantity: line.qty })),
        reasonId: TRENDYOL_UNSUPPLIED_REASONS[reason],
      },
      // Sent twice, Trendyol refuses the second (the lines are gone); the job reads first
      idempotent: false,
      schema: anything,
    })
  }

  return { fetchClaims, getClaim, decide, rejectReasons, unsupplied }
}
