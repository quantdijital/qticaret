import type { ChatStep } from "./api/types"

/**
 * The steps finished so far: each tool step a later step followed, by
 * its "done" words, a step said twice listed once.
 */
export function finishedSteps(steps: readonly ChatStep[]): string[] {
  const done: string[] = []
  steps.slice(0, -1).forEach((step) => {
    if (step.done !== undefined && !done.includes(step.done)) {
      done.push(step.done)
    }
  })
  return done
}

/** A landed turn's steps: every tool step's "done" words, the last one's too, each once. */
export function landedSteps(steps: readonly ChatStep[]): string[] {
  return finishedSteps([...steps, { kind: "thinking", label: "" }])
}
