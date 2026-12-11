import { asValue } from "@medusajs/framework/awilix"
import { createMedusaContainer } from "@medusajs/framework/utils"
import { createStep, createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { CP_PUSH_MODULE } from "../../../modules/cp-push"
import type { CpPushDeviceRow } from "../../../modules/cp-push/service"
import { MAX_FAILURES, recordPushOutcomesStep } from "../steps"
import type { PushResult } from "../steps"

/**
 * What the sends learnt, written and undone (adr/0094 Ek 2026-12-11): the
 * record step run in a workflow of its own, once alone and once followed
 * by a step that fails, so its compensation puts the rows back.
 */

const row = (id: string, failure_count: number): CpPushDeviceRow => ({
  id,
  user_id: "cpu_1",
  endpoint_hash: `h_${id}`,
  sealed: "sealed",
  label: "Telefon",
  groups: ["health"],
  last_seen_at: new Date("2026-12-01T00:00:00Z"),
  registered_at: new Date("2026-12-01T00:00:00Z"),
  failure_count,
})

const service = {
  listCpPushDevices: jest.fn(),
  deleteCpPushDevices: jest.fn(),
  updateCpPushDevices: jest.fn(),
  createCpPushDevices: jest.fn(),
}

const recordOnly = createWorkflow("test-cp-push-record", (input: { results: PushResult[] }) => {
  const gone = recordPushOutcomesStep(input.results)
  return new WorkflowResponse(gone)
})

const failAfter = createStep("test-cp-push-fail", () => {
  throw new Error("a later step failed")
})
const recordThenFail = createWorkflow(
  "test-cp-push-record-then-fail",
  (input: { results: PushResult[] }) => {
    const gone = recordPushOutcomesStep(input.results)
    failAfter()
    return new WorkflowResponse(gone)
  }
)

const containerOf = () => {
  const container = createMedusaContainer()
  container.register(CP_PUSH_MODULE, asValue(service))
  return container
}

const ROWS = [row("dev_gone", 0), row("dev_ok", 3), row("dev_bad", MAX_FAILURES - 1)]
const RESULTS: PushResult[] = [
  { device_id: "dev_gone", outcome: "gone" },
  { device_id: "dev_ok", outcome: "sent" },
  { device_id: "dev_bad", outcome: "failed" },
]

beforeEach(() => {
  jest.resetAllMocks()
  service.listCpPushDevices.mockResolvedValue(ROWS)
})

describe("recordPushOutcomesStep", () => {
  it("deletes the gone and the fifth failure, marks the reached one seen", async () => {
    const { result } = await recordOnly(containerOf()).run({
      input: { results: RESULTS },
      throwOnError: true,
    })
    expect(result).toBe(2)
    expect(service.deleteCpPushDevices).toHaveBeenCalledWith(["dev_gone", "dev_bad"])
    expect(service.updateCpPushDevices).toHaveBeenCalledWith([
      { id: "dev_ok", failure_count: 0, last_seen_at: expect.any(Date) as Date },
    ])
    expect(service.createCpPushDevices).not.toHaveBeenCalled()
  })

  it("counts a failure below the threshold without deleting", async () => {
    service.listCpPushDevices.mockResolvedValue([row("dev_bad", 1)])
    await recordOnly(containerOf()).run({
      input: { results: [{ device_id: "dev_bad", outcome: "failed" }] },
      throwOnError: true,
    })
    expect(service.deleteCpPushDevices).not.toHaveBeenCalled()
    expect(service.updateCpPushDevices).toHaveBeenCalledWith([{ id: "dev_bad", failure_count: 2 }])
  })

  it("with no results reads and writes nothing", async () => {
    const { result } = await recordOnly(containerOf()).run({
      input: { results: [] },
      throwOnError: true,
    })
    expect(result).toBe(0)
    expect(service.listCpPushDevices).not.toHaveBeenCalled()
    expect(service.deleteCpPushDevices).not.toHaveBeenCalled()
  })

  it("undone, puts the deleted rows back and the kept ones as they were", async () => {
    service.listCpPushDevices
      // The step reads the rows before
      .mockResolvedValueOnce(ROWS)
      // The compensation finds only the one it kept
      .mockResolvedValueOnce([{ id: "dev_ok" }])
    const { errors } = await recordThenFail(containerOf()).run({
      input: { results: RESULTS },
      throwOnError: false,
    })
    expect(errors.length).toBeGreaterThan(0)
    expect(service.updateCpPushDevices).toHaveBeenLastCalledWith([
      { id: "dev_ok", failure_count: 3, last_seen_at: new Date("2026-12-01T00:00:00Z") },
    ])
    const calls = service.createCpPushDevices.mock.calls as unknown as [{ id: string }[]][]
    const recreated = calls[0]?.[0] ?? []
    expect(recreated.map((each) => each.id)).toEqual(["dev_gone", "dev_bad"])
    expect(recreated[1]).toMatchObject({ failure_count: MAX_FAILURES - 1, user_id: "cpu_1" })
  })
})
