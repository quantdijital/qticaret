import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { ConflictError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { stripBuyerData } from "../../lib/marketplaces/buyer-redact"
import type { ClaimDecision } from "../../lib/marketplaces/claims"
import { issueOf } from "../../lib/marketplaces/issues"
import type { MarketplaceIssue } from "../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { openAdapter } from "./adapters"
import { CLAIM_FIELDS, MAX_CLAIM_ATTEMPTS, claimRetryAfter } from "./claims-rows"
import type { ClaimRow } from "./claims-rows"
import { applyClaim } from "./claims-sync"
import type { ClaimContext } from "./claims-sync"
import { noteCallFailed, noteCallWorked } from "./core"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The shop's answer to a claim (T-P8; pazaryeri.md §6 `approveClaimWorkflow`).
 * The panel only moves the row `waiting` → `approving`/`rejecting` with its
 * decision (conditional: two clicks, one decision; a claim the marketplace
 * already took is 409). The claims job sends it: the claim read first (the
 * marketplace may have accepted it by itself, or a run died after the
 * call: then nothing is sent again), the call, the claim read again. Our
 * status follows only what the marketplace says (`applyClaim`): a decision
 * it refused never shows as made here. Five failures or a refusal put the
 * claim back to `waiting` with the error, and say so.
 */

export interface PanelDecision {
  decision: "approve" | "reject"
  restock?: boolean
  reason_id?: string
  text?: string
}

export async function decideClaimFromPanel(
  container: Container,
  channel: MarketplaceChannelName,
  claimId: string,
  input: PanelDecision,
  staffId: string
): Promise<void> {
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceClaims(
    { id: claimId, channel, market: DEFAULT_MARKET },
    { select: ["id", "status"], take: 1 }
  )
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.claim_not_found")
  }
  const moved = await marketplace.moveClaim(claimId, ["waiting"], {
    status: input.decision === "approve" ? "approving" : "rejecting",
    restock: input.decision === "approve" && input.restock === true,
    reject_reason_id: input.decision === "reject" ? (input.reason_id ?? null) : null,
    reject_text: input.decision === "reject" ? (input.text ?? null) : null,
    decided_by: staffId,
    decided_at: new Date(),
    decision_attempts: 0,
    decision_retry_after: null,
    decision_error: null,
    decision_sent_at: null,
  })
  if (!moved) {
    throw new ConflictError("marketplaces.claim_not_waiting")
  }
}

/** The decision as the marketplace takes it: the units still waiting. */
export function decisionOf(row: ClaimRow): ClaimDecision | null {
  const itemIds = row.items
    .filter((item) => item.stage === "waiting")
    .map((item) => item.remote_item_id)
  if (itemIds.length === 0) {
    return null
  }
  if (row.status === "approving") {
    return { kind: "approve", itemIds }
  }
  if (row.status === "rejecting" && row.reject_reason_id) {
    return {
      kind: "reject",
      itemIds,
      reasonId: row.reject_reason_id,
      description: row.reject_text ?? "",
    }
  }
  return null
}

/**
 * The call. No compensation: a claim's approval or rejection cannot be
 * taken back on the marketplace, and the steps after it only read.
 */
const sendClaimDecisionStep = createStep(
  "marketplace-send-claim-decision",
  async (input: { channel: MarketplaceChannelName; claim_id: string }, { container }) => {
    const [row] = (await marketplaceOf(container).listMarketplaceClaims(
      { id: input.claim_id },
      { select: [...CLAIM_FIELDS], take: 1 }
    )) as unknown as ClaimRow[]
    const decision = row ? decisionOf(row) : null
    if (!row || !decision) {
      return new StepResponse({ sent: false })
    }
    const adapter = await openAdapter(container, input.channel)
    if (!adapter.decideClaim) {
      throw new Error(`marketplaces: ${input.channel} takes no claim decision`)
    }
    await adapter.decideClaim({ market: DEFAULT_MARKET }, row.remote_claim_id, decision)
    // Kept so the decision is read again for a while, not sent again at once
    await marketplaceOf(container).moveClaim(row.id, [row.status], { decision_sent_at: new Date() })
    return new StepResponse({ sent: true })
  }
)

export const sendClaimDecisionWorkflow = createWorkflow(
  "marketplace-send-claim-decision",
  (input: { channel: MarketplaceChannelName; claim_id: string }) =>
    new WorkflowResponse(sendClaimDecisionStep(input))
)

/** The channel's decisions due, each read before and after its call. */
export async function sendClaimDecisions(
  context: ClaimContext,
  adapter: MarketplaceAdapter
): Promise<void> {
  if (!adapter.decideClaim || !adapter.getClaim) {
    return
  }
  const marketplace = marketplaceOf(context.container)
  const rows = (
    (await marketplace.listMarketplaceClaims(
      {
        channel: context.channel,
        market: DEFAULT_MARKET,
        status: ["approving", "rejecting"],
        // Due ones only: twenty backing off must not hide one due (the 48 hours run)
        $or: [{ decision_retry_after: null }, { decision_retry_after: { $lte: context.at } }],
      },
      { select: [...CLAIM_FIELDS], take: 20, order: { decided_at: "ASC" } }
    )) as unknown as ClaimRow[]
  ).filter(
    (row) =>
      !row.decision_retry_after ||
      new Date(row.decision_retry_after).getTime() <= context.at.getTime()
  )
  const market = { market: DEFAULT_MARKET }
  for (const row of rows) {
    try {
      // Read first: accepted by itself, or decided by a run that died after its call
      const before = await adapter.getClaim(market, row.remote_claim_id)
      if (before) {
        await applyClaim(context, before)
      }
      if (!before?.items.some((item) => item.stage === "waiting")) {
        continue
      }
      if (sentLately(row, context.at)) {
        // Sent a short while ago and not seen yet: read again, not sent again (counted)
        await notSeen(context, row, new Error("marketplaces: decision not seen on the claim"))
        continue
      }
      const { result } = await sendClaimDecisionWorkflow(context.container as MedusaContainer).run({
        input: { channel: context.channel, claim_id: row.id },
      })
      await noteCallWorked(context.container, context.channel)
      const after = result.sent ? await adapter.getClaim(market, row.remote_claim_id) : null
      if (after) {
        await applyClaim(context, after)
      }
      if (!after || after.items.some((item) => item.stage === "waiting")) {
        // Sent and not seen yet: read again later, counted so it cannot go round for ever
        await notSeen(context, row, new Error("marketplaces: decision not seen on the claim"))
      }
    } catch (error) {
      await notSeen(context, row, error)
    }
  }
}

/** A decision sent this long ago may still be on its way to the claim: not sent again yet. */
export const DECISION_RESEND_AFTER_MS = 30 * 60_000

export function sentLately(row: Pick<ClaimRow, "decision_sent_at">, at: Date): boolean {
  return (
    row.decision_sent_at !== null &&
    at.getTime() - new Date(row.decision_sent_at).getTime() < DECISION_RESEND_AFTER_MS
  )
}

/**
 * Whether a failed or unseen decision stops here (PR #655 low): a refusal
 * at once; otherwise the fifth counted attempt (`attempts` is the count
 * after this one), so the row never waits past the cap.
 */
export function decisionStops(
  issue: Pick<MarketplaceIssue, "transient" | "code">,
  attempts: number
): boolean {
  return (!issue.transient && issue.code !== "unknown") || attempts >= MAX_CLAIM_ATTEMPTS
}

async function notSeen(context: ClaimContext, row: ClaimRow, error: unknown): Promise<void> {
  const issue = issueOf(error)
  const attempts = row.decision_attempts + 1
  const stop = decisionStops(issue, attempts)
  const marketplace = marketplaceOf(context.container)
  await noteCallFailed(context.container, context.channel, error, context.at)
  const moved = await marketplace.moveClaim(
    row.id,
    [row.status],
    stop
      ? {
          status: "waiting",
          decision_attempts: 0,
          decision_retry_after: null,
          decision_error: issue.code,
          decision_sent_at: null,
        }
      : {
          decision_attempts: attempts,
          decision_retry_after: claimRetryAfter(attempts, context.at),
          decision_error: issue.code,
        }
  )
  // Said only by the run whose move took: a claim moved meanwhile is not told twice
  if (stop && moved) {
    await reportIssues(
      context.container,
      context.channel,
      [
        {
          subject_type: "order",
          subject_id: row.remote_order_number,
          trigger: "fulfillment_push_failed",
          issue: {
            ...issue,
            text:
              stripBuyerData(issue.text) ||
              "İade kararı pazaryerine iletilemedi; İadeler sekmesinden yeniden karar verin",
          },
        },
      ],
      context.at
    )
  }
  logger.warn({
    event: "marketplaces.claim_decision_failed",
    channel: context.channel,
    err: errorSummary(error),
  })
}
