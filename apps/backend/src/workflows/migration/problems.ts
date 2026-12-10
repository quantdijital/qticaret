import type { ReportProblem } from "./report"

/** Problem rows one run keeps for its report; past it each is only counted (by reason). */
export const MAX_PROBLEM_ROWS = 10_000

/**
 * A run's problem rows, capped: a source of a million bad records keeps
 * the first rows for the report and counts the rest, so memory and the
 * report stay bounded while the panel's counts by reason stay whole.
 * An array to its users (`push`, spread, `map`); `map` and the like give
 * plain arrays.
 */
export class ProblemRows extends Array<ReportProblem> {
  static override get [Symbol.species](): ArrayConstructor {
    return Array
  }

  /** Rows past the cap, by `kind key`: counted, not kept. */
  readonly omitted = new Map<string, { kind: ReportProblem["kind"]; key: string; count: number }>()

  constructor(private readonly cap: number = MAX_PROBLEM_ROWS) {
    super()
  }

  override push(...items: ReportProblem[]): number {
    for (const item of items) {
      if (this.length < this.cap) {
        super.push(item)
        continue
      }
      const id = `${item.kind} ${item.key}`
      const group = this.omitted.get(id) ?? { kind: item.kind, key: item.key, count: 0 }
      group.count += 1
      this.omitted.set(id, group)
    }
    return this.length
  }

  /** How many rows were counted and not kept. */
  get omittedCount(): number {
    let total = 0
    for (const group of this.omitted.values()) {
      total += group.count
    }
    return total
  }
}

/** Rows a run counted past its cap, by reason (none for a plain array). */
export const omittedOf = (
  problems: readonly ReportProblem[]
): { kind: ReportProblem["kind"]; key: string; count: number }[] =>
  problems instanceof ProblemRows ? [...problems.omitted.values()] : []
