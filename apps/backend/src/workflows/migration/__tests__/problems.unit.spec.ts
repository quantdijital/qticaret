import { groupProblems } from "../kinds"
import { MAX_PROBLEM_ROWS, ProblemRows, omittedOf } from "../problems"
import type { ReportProblem } from "../report"

/** A run keeps at most so many problem rows; the rest are counted by reason (security review L3). */

const row = (n: number, key = "migration.order_invalid"): ReportProblem => ({
  source_key: String(n),
  key,
  kind: "order",
})

describe("a run's problem rows", () => {
  it("keeps 10,000 rows and counts the rest by reason", () => {
    expect(MAX_PROBLEM_ROWS).toBe(10_000)
    const problems: ReportProblem[] = new ProblemRows(3)
    problems.push(row(1), row(2))
    problems.push(row(3), row(4), row(5, "migration.email_invalid"))
    expect(problems).toHaveLength(3)
    expect([...problems].map((problem) => problem.source_key)).toEqual(["1", "2", "3"])
    expect(omittedOf(problems)).toEqual([
      { kind: "order", key: "migration.order_invalid", count: 1 },
      { kind: "order", key: "migration.email_invalid", count: 1 },
    ])
    // The panel's counts stay whole
    expect(groupProblems(problems)).toEqual([
      { kind: "order", key: "migration.order_invalid", count: 4, samples: [] },
      { kind: "order", key: "migration.email_invalid", count: 1, samples: [] },
    ])
    // What the report and the summary take are plain arrays
    expect(Array.isArray(problems.map((problem) => problem.key))).toBe(true)
    expect(problems.map((problem) => problem.key)).not.toBeInstanceOf(ProblemRows)
  })

  it("counts nothing omitted for a plain list", () => {
    expect(omittedOf([row(1)])).toEqual([])
  })
})
