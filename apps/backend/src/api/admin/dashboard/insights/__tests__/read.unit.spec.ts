import type { MedusaContainer } from "@medusajs/framework/types"
import type { InsightPart } from "../../../../../lib/insights"

const insightsOf = jest.fn((input: Record<string, unknown>) =>
  Object.keys(input).map((part) => ({ part }))
)
jest.mock("../../../../../lib/insights", () => ({
  ...jest.requireActual<object>("../../../../../lib/insights"),
  insightsOf: (input: Record<string, unknown>) => insightsOf(input),
}))

const loaders: Record<string, jest.Mock> = {}
jest.mock("../parts", () => ({
  readWeeks: () => Promise.resolve({}),
  PART_LOADERS: new Proxy(
    {},
    {
      get: (_target, part: string) => {
        loaders[part] ??= jest.fn(() => Promise.resolve({ part }))
        return loaders[part]
      },
    }
  ),
}))

import { logger } from "../../../../../lib/logging"
import { clearInsightsCache, readInsights } from "../read"

const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined)

const scope = {} as MedusaContainer

beforeEach(() => {
  clearInsightsCache()
  warn.mockClear()
  insightsOf.mockClear()
  for (const loader of Object.values(loaders)) {
    loader.mockReset()
    loader.mockImplementation(() => Promise.resolve({}))
  }
})

describe("the dashboard's insights read part by part", () => {
  it("leaves a failing part out, logs it once by name and answers the rest", async () => {
    const all = await readInsights(scope, () => true)
    const parts = all.insights.map((insight) => (insight as unknown as { part: string }).part)
    expect(parts).toContain("sources")
    clearInsightsCache()

    loaders["sources"]?.mockImplementation(() =>
      Promise.reject(new Error("traffic sources down: secret detail"))
    )
    const answer = await readInsights(scope, () => true)
    const left = answer.insights.map((insight) => (insight as unknown as { part: string }).part)
    expect(left).toEqual(parts.filter((part) => part !== "sources"))
    expect(Number.isNaN(Date.parse(answer.generated_at))).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    // The event and the part only: no error text, no numbers
    expect(warn).toHaveBeenCalledWith(
      { event: "dashboard.insights_part_failed", part: "sources" },
      "insights part"
    )
  })

  it("answers no insights, not an error, when every part fails", async () => {
    for (const part of ["sales", "sources", "buyers"] as InsightPart[]) {
      loaders[part] ??= jest.fn()
    }
    const allowed = (part: InsightPart) => ["sales", "sources", "buyers"].includes(part)
    for (const part of ["sales", "sources", "buyers"]) {
      loaders[part]?.mockImplementation(() => Promise.reject(new Error("down")))
    }
    const answer = await readInsights(scope, allowed)
    expect(answer.insights).toEqual([])
    expect(warn).toHaveBeenCalledTimes(3)
  })
})
