import type { MedusaContainer } from "@medusajs/framework/types"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { CLAIM_DEADLINE_WARN_MS } from "../../lib/marketplaces/claims"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { bindUnboundClaims } from "./claims-bind"
import { sendClaimDecisions } from "./claims-decide"
import { recordClaimReturns } from "./claims-return"
import { syncClaims } from "./claims-sync"
import type { ClaimContext } from "./claims-sync"
import { alertClaims } from "./issues"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"

/**
 * One claims run of a channel (T-P8), under its `claims` key: read, send
 * the shop's decisions, record the approved ones in Medusa, ring the bell
 * for claims the marketplace accepts by itself within twelve hours. A
 * read cut short throws at the end, so the run is not a success and the
 * next one reads its window again.
 */
export async function runClaims(
  container: MedusaContainer,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  at: Date = new Date()
): Promise<void> {
  if (!adapter.fetchClaims) {
    return
  }
  await underChannelLock(container, channel, "claims", async () => {
    const context: ClaimContext = { container, channel, at }
    const marketplace = marketplaceOf(container)
    const [run] = await marketplace.listMarketplaceSyncRuns(
      { channel, market: DEFAULT_MARKET, kind: "claims" },
      { select: ["last_success_at"], take: 1 }
    )
    const last = run?.last_success_at ? new Date(run.last_success_at) : null
    const read = await syncClaims(context, adapter, last)
    await sendClaimDecisions(context, adapter)
    await bindUnboundClaims(context)
    await recordClaimReturns(context)
    await warnDeadlines(context)
    if (!read.complete) {
      throw new Error("marketplaces: the claims read was cut short")
    }
  })
}

/** Claims still waiting with less than twelve hours left: told once each. */
export async function warnDeadlines(context: ClaimContext): Promise<number> {
  const marketplace = marketplaceOf(context.container)
  const due = await marketplace.listMarketplaceClaims(
    {
      channel: context.channel,
      market: DEFAULT_MARKET,
      status: "waiting",
      deadline_alerted_at: null,
      deadline_at: { $lte: new Date(context.at.getTime() + CLAIM_DEADLINE_WARN_MS) },
    },
    { select: ["id"], take: 200 }
  )
  if (due.length === 0) {
    return 0
  }
  await marketplace.updateMarketplaceClaims({
    selector: { id: due.map((row) => row.id) },
    data: { deadline_alerted_at: context.at },
  })
  await alertClaims(context.container, context.channel, "claim_deadline", due.length, context.at)
  return due.length
}
