import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { DEFAULT_MARKET } from "../../../../../lib/marketplaces/types"
import { CLAIM_FIELDS, OPEN_CLAIM_STATUSES } from "../../../../../workflows/marketplace/claims-rows"
import type { ClaimRow } from "../../../../../workflows/marketplace/claims-rows"
import { claimLineTitles } from "../../../../../workflows/marketplace/claims-titles"
import { marketplaceOf } from "../../../../../workflows/marketplace/listings-context"
import { staffRoleOf } from "../../../../http/staff-guard"
import { channelOf } from "../validators"
import type { AdminGetMarketplaceClaimsType } from "./validators"

const DECIDED = ["approved", "rejected", "closed"]
const iso = (value: Date | string | null) => (value ? new Date(value).toISOString() : null)

/**
 * `GET /admin/marketplaces/:channel/claims` (T-P8, the Returns tab): the
 * channel's claims, the open ones by their deadline first. Each unit
 * carries the marketplace's reason as it came and ours; the buyer's note
 * is not given to a read-only member (it may name them, as an issue's
 * text, security review D4).
 */
export async function GET(
  req: MedusaRequest<unknown, AdminGetMarketplaceClaimsType>,
  res: MedusaResponse
): Promise<void> {
  const { status, limit, offset } = req.validatedQuery
  const statuses =
    status === "open" ? [...OPEN_CLAIM_STATUSES] : status === "decided" ? DECIDED : undefined
  const [rows, count] = await marketplaceOf(req.scope).listAndCountMarketplaceClaims(
    {
      channel: channelOf(req),
      market: DEFAULT_MARKET,
      ...(statuses ? { status: statuses } : {}),
    },
    {
      select: [...CLAIM_FIELDS],
      take: limit,
      skip: offset,
      order: status === "open" ? { deadline_at: "ASC", claimed_at: "ASC" } : { claimed_at: "DESC" },
    }
  )
  const plain = (await staffRoleOf(req)) === "readonly"
  const claims = rows as unknown as ClaimRow[]
  const titles = await claimLineTitles(
    req.scope,
    claims.flatMap((row) => row.items.map((item) => item.line_item_id))
  )
  res.json({
    claims: claims.map((row) => ({
      id: row.id,
      remote_claim_id: row.remote_claim_id,
      remote_order_number: row.remote_order_number,
      order_id: row.order_id,
      status: row.status,
      remote_status: row.remote_status,
      claimed_at: iso(row.claimed_at),
      deadline_at: iso(row.deadline_at),
      auto_accepted: row.auto_accepted,
      restock: row.restock,
      decided_at: iso(row.decided_at),
      decision_error: row.decision_error,
      record_state: row.record_state,
      record_error: row.record_error,
      return_request_id: row.return_request_id,
      items: row.items.map((item) => ({
        remote_item_id: item.remote_item_id,
        line_item_id: item.line_item_id,
        product_title: titles.get(item.line_item_id ?? "")?.product_title ?? null,
        variant_title: titles.get(item.line_item_id ?? "")?.variant_title ?? null,
        stage: item.stage,
        remote_status: item.remote_status,
        reason: item.reason,
        reason_name: item.reason_name,
        customer_note: plain ? null : item.customer_note,
      })),
    })),
    count,
    limit,
    offset,
  })
}
