import type { ILockingModule, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { ConflictError, isConflictError } from "../../lib/errors"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { ASYNC_JOB_MODULE } from "../../modules/async-job"
import { QUEUED_STALE_MS } from "../../modules/async-job/service"
import type AsyncJobModuleService from "../../modules/async-job/service"
import { enqueueAsyncJobWorkflow } from "../async-job/enqueue-async-job"
import { CATALOG_REFRESH_JOB, catalogLock, refreshBusy } from "./refresh"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The panel's refresh queued as a background job (`marketplaces.catalog`,
 * input `{ channel }`), checked against the shop's catalogue key first: a
 * run in progress, the weekly one too, is answered 409
 * `marketplaces.refresh_running` at once rather than queued to fail.
 * Apart from `refresh.ts`, which the job type imports: the job types and
 * the queue's workflow would import each other.
 */
export async function queueCatalogRefresh(
  container: Container,
  channel: MarketplaceChannelName,
  requestedBy: string | null
): Promise<void> {
  try {
    await container.resolve<ILockingModule>(Modules.LOCKING).execute(
      catalogLock(channel),
      async () => {
        await enqueueAsyncJobWorkflow(container as MedusaContainer).run({
          input: { type: CATALOG_REFRESH_JOB, input: { channel }, requested_by: requestedBy },
        })
      },
      { timeout: 1, expire: 30 }
    )
  } catch (error) {
    if (isConflictError(error) && error.safeMessage === "async_job.already_running") {
      throw new ConflictError("marketplaces.refresh_running", { cause: error })
    }
    throw refreshBusy(error)
  }
}

/** Whether the channel's refresh job is queued or running now, for the panel to wait on. */
export async function catalogRefreshRunning(
  container: Container,
  channel: MarketplaceChannelName
): Promise<boolean> {
  const jobs = await container.resolve<AsyncJobModuleService>(ASYNC_JOB_MODULE).listAsyncJobs(
    {
      type: CATALOG_REFRESH_JOB,
      $or: [
        { status: "running" },
        { status: "queued", created_at: { $gte: new Date(Date.now() - QUEUED_STALE_MS) } },
      ],
    },
    // The kind is one at a time: a handful at most, the channel read here
    { select: ["id", "input"], take: 10 }
  )
  return jobs.some((job) => (job.input as { channel?: unknown } | null)?.channel === channel)
}
