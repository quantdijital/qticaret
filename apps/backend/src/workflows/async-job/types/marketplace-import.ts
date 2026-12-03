import { z } from "@medusajs/framework/zod"
import { ValidationError } from "../../../lib/errors"
import { errorSummary, logger } from "../../../lib/logging"
import { channelFlag } from "../../../lib/marketplaces/channels"
import { marketplaceChannelSchema } from "../../../lib/marketplaces/types"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { CATALOG_ADAPTERS, openAdapter } from "../../marketplace/adapters"
import { assertRunnable } from "../../marketplace/core"
import { runImport } from "../../marketplace/imports/import-run"
import { readRun, touchRun } from "../../marketplace/imports/runs"
import { runScan } from "../../marketplace/imports/scan"
import type { JobType } from "./types"

export const MarketplaceImportInput = z
  .object({
    channel: marketplaceChannelSchema,
    run_id: z.string().trim().min(1).max(100),
    phase: z.enum(["scan", "import"]),
  })
  .strict()
export type MarketplaceImportInput = z.infer<typeof MarketplaceImportInput>

/**
 * A product import's run worked outside the request (adr/0092 Ek
 * 2026-12-03): the scan (every marketplace call here, in the worker) or
 * the import of the chosen items. Queued only by the import's routes and
 * the recovery job; the run itself keeps one job a channel at a time (its
 * status and the channel's import lock), so the kind is not a singleton
 * (two channels import side by side). The flag and the channel's gate are
 * checked again as it runs. A failure is kept on the run as a key.
 */
export const marketplaceImport: JobType<MarketplaceImportInput> = {
  input: MarketplaceImportInput,
  singleton: false,
  internal: true,
  managersOnly: true,
  resultTtlDays: 7,
  containsPersonalData: false,
  prepare: async (container, input) => {
    const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    if (
      !CATALOG_ADAPTERS[input.channel] ||
      !(await settings.isFeatureEnabled(channelFlag(input.channel)))
    ) {
      throw new ValidationError("async_job.type_unknown", { field: "type" })
    }
    return input
  },
  execute: async ({ container, job, progress }, input) => {
    const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    if (!(await settings.isFeatureEnabled(channelFlag(input.channel)))) {
      throw new ValidationError(`marketplaces.${input.channel}_not_in_plan`)
    }
    const run = await readRun(container, input.channel, input.run_id)
    let percent = 1
    const beat = async () => {
      percent = Math.min(99, percent + 1)
      await progress(percent)
    }
    await progress(percent)
    try {
      await assertRunnable(container, input.channel, "import")
      if (input.phase === "scan") {
        const adapter = await openAdapter(container, input.channel)
        const status = await runScan(container, input.channel, adapter, run.id, beat)
        return { summary: { channel: input.channel, run_id: run.id, phase: input.phase, status } }
      }
      const status = await runImport(
        container,
        input.channel,
        run.id,
        { job_id: job.id, actor_id: job.requested_by ?? null },
        beat
      )
      return { summary: { channel: input.channel, run_id: run.id, phase: input.phase, status } }
    } catch (error) {
      logger.warn({
        event: "marketplaces.import_run_failed",
        channel: input.channel,
        phase: input.phase,
        err: errorSummary(error),
      })
      const key =
        typeof (error as { safeMessage?: unknown }).safeMessage === "string"
          ? (error as { safeMessage: string }).safeMessage.slice(0, 200)
          : `marketplaces.import_${input.phase}_failed`
      // A scan that failed is over; an import keeps its items' outcomes and may be tried again
      await touchRun(container, run.id, {
        status: "failed",
        finished_at: new Date(),
        last_error: key,
      })
      throw error
    }
  },
}
