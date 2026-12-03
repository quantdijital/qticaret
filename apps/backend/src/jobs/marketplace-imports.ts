import type { MedusaContainer } from "@medusajs/framework/types"
import { channelFlag } from "../lib/marketplaces/channels"
import { errorSummary, logger } from "../lib/logging"
import {
  ACTIVE_RUN_STATUSES,
  RUN_RECOVERIES_MAX,
  RUN_STALE_MS,
} from "../lib/marketplaces/import/types"
import { DEFAULT_MARKET, marketplaceChannelSchema } from "../lib/marketplaces/types"
import { planModeFor } from "../lib/plan-guard"
import { ASYNC_JOB_MODULE } from "../modules/async-job"
import type AsyncJobModuleService from "../modules/async-job/service"
import { MARKETPLACE_MODULE } from "../modules/marketplace"
import type MarketplaceModuleService from "../modules/marketplace/service"
import { PLATFORM_SETTINGS_MODULE } from "../modules/platform-settings"
import type PlatformSettingsModuleService from "../modules/platform-settings/service"
import { queueImportJob } from "../workflows/marketplace/imports/control"
import { giveUpRun } from "../workflows/marketplace/imports/report"
import { touchRun } from "../workflows/marketplace/imports/runs"

/**
 * Product import runs left by a job that died (a deploy, a crash): a run
 * scanning or importing with no sign of life for `RUN_STALE_MS`, its job
 * no longer queued or running, gets a new job that takes up where it was
 * (a scan starts over; an import claims its items again, each tried at
 * most three times). A run resumed `RUN_RECOVERIES_MAX` times that went
 * silent again is `failed` with an issue (review O3: a run that kills its
 * worker is not queued for ever); the shop tries it again. A channel whose
 * flag went off is left alone; its run waits for the flag.
 */
export default async function marketplaceImportsRecovery(container: MedusaContainer) {
  if ((await planModeFor(container)) === "suspended") {
    return
  }
  const marketplace = container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
  const runs = await marketplace.listMarketplaceImportRuns(
    {
      market: DEFAULT_MARKET,
      status: [...ACTIVE_RUN_STATUSES],
      heartbeat_at: { $lt: new Date(Date.now() - RUN_STALE_MS) },
    },
    { select: ["id", "channel", "status", "job_id", "requested_by", "recoveries"], take: 20 }
  )
  if (runs.length === 0) {
    return
  }
  const flags = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const jobs = container.resolve<AsyncJobModuleService>(ASYNC_JOB_MODULE)
  for (const run of runs) {
    const channel = marketplaceChannelSchema.safeParse(run.channel)
    if (!channel.success) {
      continue
    }
    try {
      if (!(await flags.isFeatureEnabled(channelFlag(channel.data)))) {
        continue
      }
      const [job] = run.job_id
        ? await jobs.listAsyncJobs({ id: run.job_id }, { select: ["status"], take: 1 })
        : []
      if (job && (job.status === "queued" || job.status === "running")) {
        continue
      }
      if (run.recoveries >= RUN_RECOVERIES_MAX) {
        await giveUpRun(container, channel.data, run.id, new Date())
        continue
      }
      // Seen now: the next pass leaves it to the new job
      await touchRun(container, run.id, { recoveries: run.recoveries + 1 })
      await queueImportJob(
        container,
        {
          channel: channel.data,
          run_id: run.id,
          phase: run.status === "importing" ? "import" : "scan",
        },
        run.requested_by,
        {}
      )
    } catch (error) {
      logger.warn({
        event: "marketplaces.import_recovery_failed",
        channel: run.channel,
        err: errorSummary(error),
      })
    }
  }
}

export const config = {
  name: "marketplace-imports-recovery",
  schedule: "*/5 * * * *",
}
