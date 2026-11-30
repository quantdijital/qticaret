import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { DAY_MS, withinSendingHours } from "../lib/marketing-automations/rules"
import { planModeFor } from "../lib/plan-guard"
import { MARKETING_AUTOMATIONS_MODULE } from "../modules/marketing-automations"
import { AUTOMATION_KINDS } from "../modules/marketing-automations/models/automation-send"
import type { AutomationKind } from "../modules/marketing-automations/models/automation-send"
import type MarketingAutomationsModuleService from "../modules/marketing-automations/service"
import { PLATFORM_SETTINGS_MODULE } from "../modules/platform-settings"
import type { AutomationSettings } from "../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../modules/platform-settings/service"
import { brandOf } from "../workflows/messaging/brand"
import { runAutomationWorkflow } from "../workflows/marketing/automations/send"
import { isLockBusy } from "../workflows/pricing/price-history"

/** E-mails one automation tries in one run at most; the rest wait for the next. */
const BATCH = 100
/** How long a run waits for one already going (seconds); past this it leaves the work to the next. */
const WAIT_S = 60
/** How long a send row is kept (KVKK, docs/kvkk-envanter.md): long enough to stop a repeat. */
export const KEEP_DAYS = 400

const SWITCHES: Readonly<Record<AutomationKind, keyof AutomationSettings>> = {
  welcome: "welcome_enabled",
  review_request: "review_request_enabled",
  winback: "winback_enabled",
  price_drop: "price_drop_enabled",
}

/** The automations the shop turned on, in a fixed order. */
export const enabledAutomations = (settings: AutomationSettings): AutomationKind[] =>
  AUTOMATION_KINDS.filter((kind) => settings[SWITCHES[kind]] === true)

/**
 * The ready-made marketing automations (docs/27 M4): each one the shop
 * turned on gets a turn, by day only (Türkiye's 09:00–21:00), while the
 * shop is open and has a storefront to link to. One run at a time: runs
 * wait for each other, and each key is claimed before it is sent, so a
 * reason is told once however often the job comes.
 */
export default async function marketingAutomations(container: MedusaContainer) {
  try {
    await container
      .resolve(Modules.LOCKING)
      .execute("marketing-automations", () => runAutomations(container, new Date()), {
        timeout: WAIT_S,
      })
  } catch (error) {
    if (!isLockBusy(error)) {
      throw error
    }
    logger.warn({ event: "automations.busy" })
  }
}

export async function runAutomations(container: MedusaContainer, now: Date): Promise<void> {
  await pruneOld(container, now)
  // adr/0061 Ek C15: a restricted or suspended shop sends no marketing message
  if ((await planModeFor(container)) !== "open" || !withinSendingHours(now)) {
    return
  }
  const settings = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("automations")) as unknown as AutomationSettings
  const kinds = enabledAutomations(settings)
  if (kinds.length === 0 || !(await brandOf(container)).storefrontUrl) {
    return
  }
  for (const automation of kinds) {
    try {
      const { result } = await runAutomationWorkflow(container).run({
        input: { automation, limit: BATCH },
      })
      if (Object.keys(result.outcomes).length > 0) {
        logger.info({ event: "automations.run", automation, ...result })
      }
      if (result.stopped) {
        // Credits spent, the day's quota used or the channel off: the others would meet it too
        return
      }
    } catch (error) {
      logger.warn({ event: "automations.failed", automation, err: errorSummary(error) })
    }
  }
}

async function pruneOld(container: MedusaContainer, now: Date): Promise<void> {
  try {
    await container
      .resolve<MarketingAutomationsModuleService>(MARKETING_AUTOMATIONS_MODULE)
      .pruneBefore(new Date(now.getTime() - KEEP_DAYS * DAY_MS))
  } catch (error) {
    logger.warn({ event: "automations.prune_failed", err: errorSummary(error) })
  }
}

export const config = {
  name: "marketing-automations",
  schedule: "*/30 * * * *",
}
