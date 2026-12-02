import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { RemoteOrder } from "../../lib/marketplaces/adapter"
import type { SellerCancelReason } from "../../lib/marketplaces/claims"
import { CLOSED_STAGES } from "../../lib/marketplaces/stages"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { openAdapter } from "./adapters"
import { marketplaceOf } from "./listings-context"

/**
 * The shop's cancel told to the marketplace (T-P8; pazaryeri.md §5
 * "tedarik edilemedi"): the order's packages read first, then the lines
 * still live there cancelled where they now are (a split may have moved
 * them), then the request cleared. Read first, so a run that died after
 * the call and before the clear finds the lines gone and only clears:
 * never a second cancel. The call has no compensation: a marketplace's
 * cancel cannot be taken back, and nothing after it can fail but the
 * clear, which the next run makes again. The order itself follows the
 * marketplace's packages on the next order read (`applyOrder`: the line
 * let go, the Medusa order lowered or cancelled, O6).
 */

export interface CancelRequest {
  lines: { remote_line_id: string; quantity: number }[]
  reason: SellerCancelReason
  by: string
  at: string
}

/** A kept request with lines to cancel; anything else is not sent (security review O3). */
export function isCancelRequest(value: unknown): value is CancelRequest {
  const lines = (value as { lines?: unknown } | null)?.lines
  return Array.isArray(lines) && lines.length > 0
}

export interface SellerCancelInput {
  package_id: string
  channel: MarketplaceChannelName
  remote_order_number: string
  request: CancelRequest
}

/** The requested lines still live on the marketplace, by the package now holding them. */
export function liveCancelLines(
  packages: readonly RemoteOrder[],
  request: CancelRequest
): Map<string, { remoteLineId: string; qty: number }[]> {
  const out = new Map<string, { remoteLineId: string; qty: number }[]>()
  for (const line of request.lines) {
    const holder = packages.find(
      (pkg) =>
        pkg.remotePackageId !== null &&
        !CLOSED_STAGES.has(pkg.stage) &&
        pkg.lines.some((each) => each.remoteLineId === line.remote_line_id && !each.cancelled)
    )
    if (holder?.remotePackageId) {
      const group = out.get(holder.remotePackageId) ?? []
      group.push({ remoteLineId: line.remote_line_id, qty: line.quantity })
      out.set(holder.remotePackageId, group)
    }
  }
  return out
}

export const sendSellerCancelStep = createStep(
  "marketplace-send-seller-cancel",
  async (input: SellerCancelInput, { container }) => {
    const adapter = await openAdapter(container, input.channel)
    if (!adapter.cancelLines || !adapter.getOrderPackages) {
      throw new Error(`marketplaces: ${input.channel} has no seller cancel`)
    }
    const market = { market: DEFAULT_MARKET }
    const packages = await adapter.getOrderPackages(market, input.remote_order_number)
    const live = liveCancelLines(packages, input.request)
    for (const [remotePackageId, lines] of live) {
      await adapter.cancelLines(market, remotePackageId, lines, input.request.reason)
    }
    return new StepResponse({ sent: live.size })
  }
)

const clearCancelStep = createStep(
  "marketplace-clear-seller-cancel",
  async (input: { package_id: string }, { container }) => {
    await marketplaceOf(container).updateMarketplacePackages({
      id: input.package_id,
      cancel_request: null,
      cancel_attempts: 0,
      cancel_retry_after: null,
      cancel_error: null,
    })
    return new StepResponse(undefined)
  }
)

export const sendSellerCancelWorkflow = createWorkflow(
  "marketplace-send-seller-cancel",
  (input: SellerCancelInput) => {
    const result = sendSellerCancelStep(input)
    clearCancelStep({ package_id: input.package_id })
    return new WorkflowResponse(result)
  }
)

export const runSellerCancel = (container: MedusaContainer, input: SellerCancelInput) =>
  sendSellerCancelWorkflow(container).run({ input })
