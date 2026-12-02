import type { Run, RunStep } from "./api"
import { RUN_KINDS } from "./words"

/**
 * What a failed run means for the shop and for staff (RunTimeline's
 * failure box): where the shop stands, by what the run's other steps say,
 * and what to do next, by its kind.
 */

/** Where the shop stands after a failed step, by what the run's other steps say. */
export function shopStateKey(run: Run, step: RunStep): string {
  const steps = run.steps ?? []
  if (run.error_code?.includes("compensation_failed")) {
    return "run.state.undoFailed"
  }
  if (steps.some((each) => each.status === "compensated")) {
    return "run.state.undone"
  }
  if (steps.every((each) => each.position >= step.position || each.status === "skipped")) {
    return "run.state.untouched"
  }
  return "run.state.kept"
}

/** What to do next, by the run's kind; another kind says it generally. */
export const nextKey = (kind: string): string =>
  (RUN_KINDS as readonly string[]).includes(kind) ? `run.next.${kind}` : "run.next.other"
