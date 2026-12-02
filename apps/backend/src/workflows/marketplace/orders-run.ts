import type { MedusaContainer } from "@medusajs/framework/types"
import { isConflictError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { channelFlag } from "../../lib/marketplaces/channels"
import { issueCodeOf } from "../../lib/marketplaces/issues"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { planModeFor } from "../../lib/plan-guard"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { CATALOG_ADAPTERS, openAdapter } from "./adapters"
import { assertRunnable, noteSync } from "./core"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Whether a channel's sold orders are still read (adr/0092 §7, pazaryeri.md
 * §9), keeping `state` in step with the plan: the channel's flag off or the
 * package suspended makes it `suspended_plan` once (the stock job sends 0
 * once, T-P4); its orders are read on for thirty days, then no more. The
 * flag back on makes it `active` again; the order poll then fills the gap
 * from its last window (`import_gap` past what the marketplace lists).
 */
export const PLAN_GRACE_MS = 30 * 24 * 60 * 60 * 1000

export type PlanStanding = "on" | "grace" | "off"

export async function planStanding(
  container: Container,
  channel: MarketplaceChannelName,
  at: Date = new Date()
): Promise<PlanStanding> {
  const flags = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const allowed =
    (await planModeFor(container as MedusaContainer)) !== "suspended" &&
    (await flags.isFeatureEnabled(channelFlag(channel)))
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { take: 1, select: ["id", "state", "state_changed_at", "bound_instance"] }
  )
  if (!row?.bound_instance) {
    return allowed ? "on" : "off"
  }
  if (allowed) {
    if (row.state === "suspended_plan") {
      await marketplace.updateMarketplaceChannels({
        id: row.id,
        state: "active",
        state_changed_at: at,
      })
    }
    return "on"
  }
  if (row.state !== "suspended_plan") {
    await marketplace.updateMarketplaceChannels({
      id: row.id,
      state: "suspended_plan",
      state_changed_at: at,
    })
    return "grace"
  }
  const since = row.state_changed_at ? new Date(row.state_changed_at).getTime() : at.getTime()
  return at.getTime() - since < PLAN_GRACE_MS ? "grace" : "off"
}

/**
 * Every channel's work of one kind that reads orders: a stored account,
 * the plan's standing, the gate open for `work`; one channel's failure
 * does not stop the next. `run` gets the channel's adapter.
 */
export async function forEachOrderChannel(
  container: MedusaContainer,
  work: "orders" | "stock" | "fulfillment" | "claims" | "questions" | "settlements",
  run: (
    channel: MarketplaceChannelName,
    adapter: MarketplaceAdapter,
    standing: PlanStanding
  ) => Promise<void>,
  /** Only these channels (the stock job: the ones whose run is due). */
  only?: ReadonlySet<MarketplaceChannelName>
): Promise<void> {
  for (const [channel, catalog] of Object.entries(CATALOG_ADAPTERS) as [
    MarketplaceChannelName,
    NonNullable<(typeof CATALOG_ADAPTERS)[MarketplaceChannelName]>,
  ][]) {
    try {
      if (only && !only.has(channel)) {
        continue
      }
      if (!(await catalog.connected(container))) {
        continue
      }
      const standing = await planStanding(container, channel)
      if (standing === "off") {
        continue
      }
      const adapter = await openAdapter(container, channel)
      if (work === "orders" && !adapter.fetchOrders) {
        continue
      }
      if (work === "fulfillment" && !adapter.acknowledge) {
        continue
      }
      if (work === "stock" && !adapter.pushStockPrice) {
        continue
      }
      if (
        (work === "claims" && !adapter.fetchClaims) ||
        (work === "questions" && !adapter.fetchQuestions) ||
        (work === "settlements" && !adapter.fetchSettlements)
      ) {
        continue
      }
      // A paused channel still runs the stock job: it zeroes once, and leaves a mark to send all again (T-P4)
      // A claim is part of a sold order: it runs where the packages are told (paused too)
      await assertRunnable(
        container,
        channel,
        work === "stock" ? "orders" : work === "claims" ? "fulfillment" : work
      )
      await noteSync(container, channel, work, { started: true })
      await run(channel, adapter, standing)
      await noteSync(container, channel, work, { ok: true })
    } catch (error) {
      if (isConflictError(error)) {
        // Another run holds the key, or the channel may not run here now
        continue
      }
      await noteSync(container, channel, work, { error: issueCodeOf(error) })
      logger.warn({ event: `marketplaces.${work}_run_failed`, channel, err: errorSummary(error) })
    }
  }
}
