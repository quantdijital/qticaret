import { runImport } from "../import-run"

/**
 * PR #690 verification ORTA-2: a run whose scan ages past the limit while
 * it works (or when the recovery job resumes it days later) stops before
 * the next item: no stale price is pinned, the items not reached stay for
 * a new scan, the ones adopted already stay.
 */

const HOUR = 60 * 60 * 1000
const scannedAt = new Date("2026-12-03T10:00:00Z")

const claimImportItem = jest.fn<Promise<unknown>, unknown[]>()
const listItems = jest.fn<Promise<unknown>, unknown[]>()
const updateItems = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../../listings-context", () => ({
  marketplaceOf: () => ({
    claimImportItem: (...args: unknown[]) => claimImportItem(...args),
    listMarketplaceImportItems: (...args: unknown[]) => listItems(...args),
    updateMarketplaceImportItems: (...args: unknown[]) => updateItems(...args),
  }),
}))
const readRun = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../runs", () => ({
  ...jest.requireActual<object>("../runs"),
  readRun: (...args: unknown[]) => readRun(...args),
  touchRun: () => Promise.resolve(),
}))
const giveUpRun = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../report", () => ({
  giveUpRun: (...args: unknown[]) => giveUpRun(...args),
  reportRun: () => Promise.resolve(),
}))
jest.mock("../../../../lib/plan-limits", () => ({ productAllowance: () => Promise.resolve(null) }))
jest.mock("../taxonomy", () => ({ newTaxonomy: () => ({}) }))
const createFromItem = jest.fn<Promise<unknown>, unknown[]>()
jest.mock("../create", () => ({ createFromItem: (...args: unknown[]) => createFromItem(...args) }))
jest.mock("../link", () => ({ linkFromItem: jest.fn() }))
jest.mock("../baseline", () => ({ resumeContentBaseline: jest.fn() }))

const run = { id: "mpimr_1", status: "importing", options: {}, scanned_at: scannedAt }
const item = (id: string) => ({
  id,
  run_id: run.id,
  remote_key: id,
  action: "create",
  variants: [],
})

beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers()
  readRun.mockResolvedValue({ ...run, cancel_requested: false })
  createFromItem.mockResolvedValue({ product_id: "prod_1", warnings: [] })
})

afterEach(() => {
  jest.useRealTimers()
})

it("stops before the next item once the scan is past the limit", async () => {
  jest.setSystemTime(new Date(scannedAt.getTime() + 23 * HOUR))
  claimImportItem.mockImplementationOnce(() => {
    return Promise.resolve({ id: "i1", attempts: 1 })
  })
  listItems.mockImplementationOnce(() => {
    // The first item takes long: the scan is stale before the next is claimed
    jest.setSystemTime(new Date(scannedAt.getTime() + 25 * HOUR))
    return Promise.resolve([item("i1")])
  })
  const status = await runImport(container(), "trendyol", run.id, origin, beat)
  expect(status).toBe("failed")
  expect(createFromItem).toHaveBeenCalledTimes(1)
  expect(claimImportItem).toHaveBeenCalledTimes(1)
  expect(giveUpRun).toHaveBeenCalledWith(
    expect.anything(),
    "trendyol",
    run.id,
    expect.any(Date),
    "import_scan_stale"
  )
})

it("does not start a resumed run on a stale scan", async () => {
  jest.setSystemTime(new Date(scannedAt.getTime() + 48 * HOUR))
  const status = await runImport(container(), "trendyol", run.id, origin, beat)
  expect(status).toBe("failed")
  expect(claimImportItem).not.toHaveBeenCalled()
  expect(giveUpRun).toHaveBeenCalledTimes(1)
})

// No earlier try's product (`alreadyAdopted` reads it by the group's mark)
const container = () => ({ resolve: () => ({ raw: () => Promise.resolve({ rows: [] }) }) })
const origin = { job_id: null, actor_id: null }
const beat = () => Promise.resolve()
