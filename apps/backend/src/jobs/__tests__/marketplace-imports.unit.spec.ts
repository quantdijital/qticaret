import { RUN_RECOVERIES_MAX } from "../../lib/marketplaces/import/types"
import { ASYNC_JOB_MODULE } from "../../modules/async-job"
import { MARKETPLACE_MODULE } from "../../modules/marketplace"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import marketplaceImportsRecovery from "../marketplace-imports"

/**
 * PR #683 review O3: a run the recovery job resumed `RUN_RECOVERIES_MAX`
 * times that went silent again is given up (`failed` with an issue), not
 * queued for ever; below the limit it is queued again, its count raised.
 */

jest.mock("../../lib/plan-guard/mode", () => ({ planModeFor: () => Promise.resolve("active") }))
const giveUpRun = jest.fn<Promise<void>, unknown[]>()
jest.mock("../../workflows/marketplace/imports/report", () => ({
  giveUpRun: (...args: unknown[]) => giveUpRun(...args),
}))
const queueImportJob = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../../workflows/marketplace/imports/control", () => ({
  queueImportJob: (...args: unknown[]) => queueImportJob(...args),
}))
const touchRun = jest.fn<Promise<void>, unknown[]>()
jest.mock("../../workflows/marketplace/imports/runs", () => ({
  touchRun: (...args: unknown[]) => touchRun(...args),
}))

interface Run {
  id: string
  channel: string
  status: string
  job_id: string | null
  requested_by: string | null
  recoveries: number
}
let runs: Run[] = []
const container = {
  resolve: (key: string) => {
    if (key === MARKETPLACE_MODULE) {
      return { listMarketplaceImportRuns: () => Promise.resolve(runs) }
    }
    if (key === PLATFORM_SETTINGS_MODULE) {
      return { isFeatureEnabled: () => Promise.resolve(true) }
    }
    if (key === ASYNC_JOB_MODULE) {
      return { listAsyncJobs: () => Promise.resolve([{ status: "failed" }]) }
    }
    throw new Error(`unexpected ${key}`)
  },
}

const run = (recoveries: number): Run => ({
  id: "mpimr_1",
  channel: "trendyol",
  status: "importing",
  job_id: "ajob_1",
  requested_by: "user_1",
  recoveries,
})

beforeEach(() => {
  jest.clearAllMocks()
})

describe("the import runs' recovery (review O3)", () => {
  it("queues a silent run again and counts the recovery", async () => {
    runs = [run(RUN_RECOVERIES_MAX - 1)]
    await marketplaceImportsRecovery(container as never)
    expect(touchRun).toHaveBeenCalledWith(container, "mpimr_1", {
      recoveries: RUN_RECOVERIES_MAX,
    })
    expect(queueImportJob).toHaveBeenCalledWith(
      container,
      { channel: "trendyol", run_id: "mpimr_1", phase: "import" },
      "user_1",
      {}
    )
    expect(giveUpRun).not.toHaveBeenCalled()
  })

  it("gives up a run resumed the most times: failed with an issue, not queued", async () => {
    runs = [run(RUN_RECOVERIES_MAX)]
    await marketplaceImportsRecovery(container as never)
    expect(giveUpRun).toHaveBeenCalledWith(container, "trendyol", "mpimr_1", expect.any(Date))
    expect(queueImportJob).not.toHaveBeenCalled()
    expect(touchRun).not.toHaveBeenCalled()
  })
})
