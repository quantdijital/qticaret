import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { logger } from "../../lib/logging"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The shop's own pause (adr/0092 §7; pazaryeri.md §9): `keep` stops
 * listings and stock where they are (`paused`), `zero` sends 0 stock once
 * so nothing more sells (`paused_zero`). Orders already sold are still
 * fetched and their packages told (`gate.ts`); the stock run does the
 * zeroing and, back to `active`, sends every line again (`stock_halt`).
 * A channel stopped by the plan or by refused keys is not the shop's to
 * pause or resume: those come back on their own.
 */

export type PauseMode = "keep" | "zero"

const SHOP_STATES: ReadonlySet<string> = new Set(["active", "paused", "paused_zero"])

const STATE_OF: Readonly<Record<PauseMode, "paused" | "paused_zero">> = {
  keep: "paused",
  zero: "paused_zero",
}

async function channelRow(container: Container, channel: MarketplaceChannelName) {
  const [row] = await marketplaceOf(container).listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { take: 1, select: ["id", "state"] }
  )
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.not_connected")
  }
  if (!SHOP_STATES.has(row.state)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "marketplaces.pause_not_allowed")
  }
  return row
}

async function setState(
  container: Container,
  channel: MarketplaceChannelName,
  id: string,
  from: string,
  state: "active" | "paused" | "paused_zero",
  at: Date
): Promise<{ state: string }> {
  if (from === state) {
    return { state }
  }
  // The stock run comes a minute later: the zero (or the lines sent again) goes soon
  await marketplaceOf(container).updateMarketplaceChannels({
    id,
    state,
    state_changed_at: at,
    stock_dirty_at: at,
  })
  logger.info({ event: "marketplaces.channel_state_set", channel, from, to: state })
  return { state }
}

export async function pauseChannel(
  container: Container,
  channel: MarketplaceChannelName,
  mode: PauseMode,
  at: Date = new Date()
): Promise<{ state: string }> {
  const row = await channelRow(container, channel)
  return setState(container, channel, row.id, row.state, STATE_OF[mode], at)
}

export async function resumeChannel(
  container: Container,
  channel: MarketplaceChannelName,
  at: Date = new Date()
): Promise<{ state: string }> {
  const row = await channelRow(container, channel)
  return setState(container, channel, row.id, row.state, "active", at)
}
