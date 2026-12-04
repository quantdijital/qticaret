import { actionBlockOf } from "../../../../lib/ai/chat/actions/block"
import { AI_ACTION_ALERTS } from "../../../../lib/notifications/ai-action-alerts"
import { settleOf } from "../settle"
import type { ActionRunResult } from "../steps"
import { MINUTE, rowOf } from "./action-fakes"

// The kinds' registry stands in: an undoable kind, nothing of the shop loaded
jest.mock("../registry", () => ({ actionDefOf: () => ({ undoable: true }) }))

/**
 * Browser walk 2026-12-04: a planned card run with "Şimdi uygula" said the
 * system ran it, and the bell's "applied" alert read in the future tense.
 * The run keeps who made it (`result.ran_by`, no column) and the card
 * sends it; an alert after the event gives the summary as "Plan: …".
 */

const OUTCOME = { text: "2 ürünün fiyatı güncellendi.", changed: 2, failed: 0 }

const ran: ActionRunResult = {
  outcome: OUTCOME,
  undo: { prices: [] },
  target: null,
  error: null,
}

const claimedOf = (status: "scheduled" | "confirmed") => {
  const row = rowOf({ status, run_at: new Date(Date.now() - MINUTE) })
  return { row, repeat: false, was: status }
}

describe("who made the run", () => {
  it.each(["person", "scheduler"] as const)("keeps %s with what it wrote", (by) => {
    const settle = settleOf({ claimed: claimedOf("confirmed"), ran, op: "run", by }, new Date())
    expect(settle?.result).toMatchObject({ outcome: ran.outcome, ran_by: by })
  })

  it("keeps it on a run that broke off with part written", () => {
    const partial: ActionRunResult = { ...ran, outcome: null, error: "ai.action_failed" }
    const settle = settleOf(
      { claimed: claimedOf("confirmed"), ran: partial, op: "run", by: "scheduler" },
      new Date()
    )
    expect(settle?.result).toEqual({ undo: ran.undo, ran_by: "scheduler" })
  })

  it("counts a click with no `by` as the person's", () => {
    const settle = settleOf({ claimed: claimedOf("confirmed"), ran, op: "confirm" }, new Date())
    expect(settle?.result?.ran_by).toBe("person")
  })

  it("is on the card once it ran, and left out from a row kept before it", () => {
    const now = new Date()
    const done = rowOf({
      status: "done",
      result: { outcome: OUTCOME, ran_by: "scheduler" },
    })
    expect(actionBlockOf(done, [], now).ran_by).toBe("scheduler")
    const older = rowOf({ status: "done", result: { outcome: OUTCOME } })
    expect(actionBlockOf(older, [], now)).not.toHaveProperty("ran_by")
  })
})

describe("a planned action's alerts", () => {
  it("give the summary after an event that happened, as the plan", () => {
    for (const locale of ["tr", "en"] as const) {
      const texts = AI_ACTION_ALERTS[locale]
      for (const key of [
        "ai.action_ran",
        "ai.action_team_cancelled",
        "ai.action_team_revert_failed",
        "ai.action_team_interrupted",
      ] as const) {
        expect(texts[key].description).toMatch(/\. Plan: \{\{summary\}\}$/)
      }
      // A reminder is still ahead: the summary leads
      expect(texts["ai.action_reminder"].description.startsWith("{{summary}} ")).toBe(true)
    }
    expect(AI_ACTION_ALERTS.tr["ai.action_ran"].description).toBe(
      "Sonuç sohbetinizde yazılı. Plan: {{summary}}"
    )
  })
})
