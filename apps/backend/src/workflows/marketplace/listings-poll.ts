import type { MedusaContainer } from "@medusajs/framework/types"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { CONTENT_CLOSABLE_CODES } from "../../lib/marketplaces/issues"
import { BATCH_RESULT_TTL_MS, outcomeOf, statusAfterOutcome } from "../../lib/marketplaces/listing"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { reportIssues } from "./issues"
import { listingRows, marketplaceOf } from "./listings-context"
import type { ListingRow } from "./listings-context"
import { listingCall } from "./listings-reconcile"

type Container = Pick<MedusaContainer, "resolve">

const MARKET = { market: DEFAULT_MARKET }

export interface PollSummary {
  batches: number
  done: number
  expired: number
}

/**
 * The batches still waiting (pazaryeri.md §7 `marketplace-batches`): each
 * result read while the marketplace keeps it (four hours). A line that
 * took waits for approval (or is live where there is none); a refused one
 * is `rejected` with the marketplace's reasons as they came, a document
 * asked for is `needs_document`; each told once, grouped. A batch past
 * its four hours lets go of its ref: reconcile reads its lines.
 */
export async function pollBatches(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<PollSummary> {
  const summary: PollSummary = { batches: 0, done: 0, expired: 0 }
  const poll = adapter.pollListings?.bind(adapter)
  if (!poll) {
    return summary
  }
  const rows = (await listingRows(container, channel, { status: "pending_batch" })).filter(
    (row) => row.submit_ref
  )
  const byRef = new Map<string, ListingRow[]>()
  for (const row of rows) {
    const ref = row.submit_ref ?? ""
    byRef.set(ref, [...(byRef.get(ref) ?? []), row])
  }
  const approval = adapter.capabilities(MARKET).listingApproval
  const updates: Record<string, unknown>[] = []
  const issues: IssueInput[] = []
  const took: string[] = []
  for (const [ref, lines] of byRef) {
    summary.batches++
    const sent = lines[0]?.submitted_at
    if (sent && now.getTime() - new Date(sent).getTime() > BATCH_RESULT_TTL_MS) {
      summary.expired++
      updates.push(...lines.map((row) => ({ id: row.id, submit_ref: null })))
      continue
    }
    const result = await listingCall(container, channel, now, () => poll(MARKET, ref))
    if (!result.done) {
      continue
    }
    summary.done++
    const outcomes = new Map(result.items.map((item) => [item.key, item]))
    for (const row of lines) {
      const outcome = outcomeOf(outcomes, result, row.remote_key ?? "")
      if (!outcome) {
        // Not in the result: reconcile reads it
        updates.push({ id: row.id, submit_ref: null })
        continue
      }
      const next = statusAfterOutcome(outcome, approval)
      updates.push({
        id: row.id,
        status: next.status,
        submit_ref: null,
        issues: next.issues.length > 0 ? next.issues : null,
      })
      if (outcome.ok) {
        took.push(row.variant_id)
      }
      for (const issue of next.issues) {
        issues.push({
          subject_type: "listing",
          subject_id: row.variant_id,
          trigger: issue.code === "needs_document" ? "listing_needs_document" : "listing_rejected",
          issue,
        })
      }
    }
  }
  const marketplace = marketplaceOf(container)
  if (updates.length > 0) {
    await marketplace.updateMarketplaceListings(updates as never)
  }
  for (const variant of took) {
    await marketplace.resolveIssues(
      channel,
      { subject_type: "listing", subject_id: variant, codes: CONTENT_CLOSABLE_CODES },
      now
    )
  }
  await reportIssues(container, channel, issues, now)
  return summary
}
