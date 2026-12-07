import { SUPPORT_ACTOR_PREFIX } from "@qticaret/types/control-plane"
import type {
  ActionContext,
  ActionKindDef,
  ActionOutcome,
  ExecOutcome,
  Stale,
} from "../../../../lib/ai/chat/actions/types"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type * as Registry from "../registry"
import { MINUTE, audit, fakeStore, notifications, rowOf, run } from "./action-fakes"

/**
 * adr/0093 Ek "Planlı eylemler": approving a planned card runs nothing;
 * the job runs it at its time on the approver's behalf, with their role
 * read again, the drift checked and a missed window never run late; a
 * planned return runs the stored undo; the outcome is told to the
 * approver alone. The real workflow, the store and the kind faked.
 */

const mockExecute = jest.fn<Promise<ExecOutcome | Stale>, [ActionContext]>()
const mockUndo = jest.fn<Promise<ActionOutcome>, [ActionContext, unknown, unknown]>()

jest.mock("../registry", () => {
  const actual = jest.requireActual<typeof Registry>("../registry")
  const def: Pick<ActionKindDef, "kind" | "permission" | "undoable" | "execute" | "undo"> = {
    kind: "products.update_prices",
    permission: ["POST", "/admin/products/:id"],
    undoable: true,
    execute: (context) => mockExecute(context),
    undo: (context, payload, undo) => mockUndo(context, payload, undo),
  }
  return {
    ...actual,
    actionDefOf: (kind: string) => (kind === "products.update_prices" ? def : null),
  }
})

const UNDO = { written: [{ id: "variant_1", before: 100 }] }
const DONE: ExecOutcome = {
  text: "2 ürünün fiyatı güncellendi.",
  changed: 2,
  failed: 0,
  undo: UNDO,
}
const later = (minutes: number) => new Date(Date.now() + minutes * MINUTE)

beforeEach(() => {
  jest.clearAllMocks()
  mockExecute.mockResolvedValue(DONE)
  mockUndo.mockResolvedValue({ text: "Fiyatlar geri alındı.", changed: 2, failed: 0 })
})

/** A planned action approved and waiting for its time. */
const scheduled = (fields: Parameters<typeof rowOf>[0] = {}) =>
  rowOf({ status: "scheduled", run_at: later(-1), approved_at: later(-60), ...fields })

const alertOf = (index = 0) =>
  (notifications.createNotifications.mock.calls[index] as unknown as [Record<string, unknown>])[0]

describe("approving a planned card", () => {
  it("runs nothing: the action waits, approved, and the conversation says when it runs", async () => {
    const store = fakeStore([rowOf({ run_at: later(60), revert_at: later(24 * 60) })])

    const { result, error } = await run(store, "confirm")

    expect(error).toBeNull()
    expect(mockExecute).not.toHaveBeenCalled()
    expect(result?.row.status).toBe("scheduled")
    expect(result?.row.approved_at).not.toBeNull()
    const reply = result?.message?.blocks[0] as { text: string }
    expect(reply.text).toMatch(/^Planlandı: .*uygulanacak · .*eski haline dönecek\. Sohbet kapalı/)
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: expect.objectContaining({ op: "schedule", status: "scheduled" }) as unknown,
      })
    )
    expect(notifications.createNotifications).not.toHaveBeenCalled()
  })

  it("refuses a time gone by the click: nothing planned, prepared again", async () => {
    const store = fakeStore([rowOf({ run_at: later(-1) })])

    const { error } = await run(store, "confirm")

    expect(error?.message).toBe("conflict: ai.action_schedule_passed")
    expect(store.byId.get(rowOf().id)?.status).toBe("proposed")
  })

  it("is not a support session's to make, a return alone neither", async () => {
    const support = `${SUPPORT_ACTOR_PREFIX}01JTEST`
    for (const times of [{ run_at: later(60) }, { revert_at: later(60) }]) {
      const store = fakeStore([rowOf({ user_id: support, ...times })])
      const { error } = await run(store, "confirm", { user_id: support })
      expect(error?.message).toBe("ai.action_schedule_forbidden")
    }
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("with a return alone, runs now and keeps the return in place of Undo", async () => {
    const store = fakeStore([rowOf({ revert_at: later(60) })])

    const { result } = await run(store, "confirm")

    expect(mockExecute).toHaveBeenCalledTimes(1)
    expect(result?.row).toMatchObject({ status: "done", undo_until: null })
    expect(result?.row.revert_at).not.toBeNull()
  })
})

describe("the job at a planned action's time", () => {
  it("runs it as its approver, tells them alone and marks the entry as the system's", async () => {
    const store = fakeStore([scheduled()])

    const { result, error } = await run(store, "run", { by: "scheduler" })

    expect(error).toBeNull()
    expect(result?.row.status).toBe("done")
    expect(result?.row.ran_at).not.toBeNull()
    expect(mockExecute).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user_1", scheduled: true })
    )
    expect(alertOf()).toMatchObject({
      channel: "feed",
      trigger_type: "ai.action_ran",
      receiver_id: "user_1",
      idempotency_key: `ai.action_ran:${rowOf().id}`,
      data: expect.objectContaining({ kind: "ai_action", event: "ran" }) as unknown,
    })
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: expect.objectContaining({ op: "run", executed_by: "scheduler" }) as unknown,
      })
    )
  })

  it("takes it once: two runs at the same moment, or one after, run it a single time", async () => {
    const store = fakeStore([scheduled()])

    const both = await Promise.all([
      run(store, "run", { by: "scheduler" }),
      run(store, "run", { by: "scheduler" }),
    ])
    const again = await run(store, "run", { by: "scheduler" })

    expect(mockExecute).toHaveBeenCalledTimes(1)
    expect(both.filter((each) => each.error === null)).toHaveLength(1)
    expect(again.error).not.toBeNull()
    expect(notifications.createNotifications).toHaveBeenCalledTimes(1)
  })

  it("runs nothing before its time", async () => {
    const store = fakeStore([scheduled({ run_at: later(30) })])

    const { error } = await run(store, "run", { by: "scheduler" })

    expect(error?.message).toBe("conflict: ai.action_in_progress")
    expect(mockExecute).not.toHaveBeenCalled()
    expect(store.byId.get(rowOf().id)?.status).toBe("scheduled")
  })

  it("runs nothing for an approver gone or whose role no longer allows it: failed, told if still here", async () => {
    for (const role of [null, "readonly"] as const) {
      jest.clearAllMocks()
      const store = fakeStore([scheduled()])

      const { result } = await run(store, "run", { by: "scheduler", role })

      expect(mockExecute).not.toHaveBeenCalled()
      expect(result?.row).toMatchObject({
        status: "failed",
        error_code: "ai.action_forbidden_at_run",
      })
      if (role === null) {
        // Gone: no one to tell
        expect(notifications.createNotifications).not.toHaveBeenCalled()
        continue
      }
      expect(alertOf()).toMatchObject({
        trigger_type: "ai.action_failed",
        receiver_id: "user_1",
        data: expect.objectContaining({ error_code: "ai.action_forbidden_at_run" }) as unknown,
      })
    }
  })

  it("writes nothing on records that moved since the card: failed, its reason in the chat", async () => {
    mockExecute.mockResolvedValueOnce(STALE)
    const store = fakeStore([scheduled({ revert_at: later(60) })])

    const { result } = await run(store, "run", { by: "scheduler" })

    expect(result?.row).toMatchObject({
      status: "failed",
      error_code: "ai.action_stale",
      revert_at: null,
    })
    expect((result?.message?.blocks[0] as { text: string }).text).toMatch(/^İşlem uygulanamadı: /)
    expect(alertOf()).toMatchObject({ trigger_type: "ai.action_failed" })
  })

  it("never runs a time missed by more than the grace", async () => {
    const store = fakeStore([scheduled({ run_at: later(-7 * 60) })])

    const { result } = await run(store, "run", { by: "scheduler" })

    expect(mockExecute).not.toHaveBeenCalled()
    expect(result?.row).toMatchObject({ status: "failed", error_code: "ai.action_missed" })
  })
})

describe("a planned return", () => {
  const ran = (fields: Parameters<typeof rowOf>[0] = {}) =>
    rowOf({
      status: "done",
      run_at: later(-120),
      ran_at: later(-120),
      revert_at: later(-1),
      result: { outcome: { text: "x", changed: 2, failed: 0 }, undo: UNDO },
      approved_at: later(-180),
      ...fields,
    })

  it("runs the stored undo at its time and tells the approver", async () => {
    const store = fakeStore([ran()])

    const { result } = await run(store, "revert", { by: "scheduler" })

    expect(mockUndo).toHaveBeenCalledWith(expect.anything(), expect.anything(), UNDO)
    expect(result?.row.status).toBe("undone")
    expect(alertOf()).toMatchObject({ trigger_type: "ai.action_reverted", receiver_id: "user_1" })
  })

  it("that can put nothing back leaves the change, drops the plan and says so", async () => {
    mockUndo.mockResolvedValueOnce({ text: "", changed: 0, failed: 2 })
    const store = fakeStore([ran()])

    const { result } = await run(store, "revert", { by: "scheduler" })

    expect(result?.row).toMatchObject({
      status: "done",
      revert_at: null,
      error_code: "ai.action_undo_unavailable",
    })
    expect(alertOf()).toMatchObject({ trigger_type: "ai.action_revert_failed" })
  })

  it("is the job's alone: a person asking for it reaches nothing", async () => {
    const store = fakeStore([ran()])

    const { error } = await run(store, "revert")

    expect(error?.message).toBe("ai.action_not_found")
    expect(mockUndo).not.toHaveBeenCalled()
  })

  it("taken off keeps the change, and Undo comes back within its window", async () => {
    const store = fakeStore([ran({ ran_at: later(-5), revert_at: later(60) })])

    const { result } = await run(store, "cancel_revert")

    expect(result?.row.revert_at).toBeNull()
    expect(result?.row.undo_until).not.toBeNull()
    expect((result?.message?.blocks[0] as { text: string }).text).toContain(
      "dönüş planı iptal edildi"
    )
    expect(mockUndo).not.toHaveBeenCalled()
  })
})

describe("run now and cancel", () => {
  it("runs one's own planned action now, its return kept", async () => {
    const store = fakeStore([scheduled({ run_at: later(60), revert_at: later(120) })])

    const { result } = await run(store, "run")

    expect(mockExecute).toHaveBeenCalledTimes(1)
    expect(result?.row.status).toBe("done")
    expect(result?.row.revert_at).not.toBeNull()
  })

  it("is not another's to run now, an owner neither", async () => {
    const store = fakeStore([scheduled({ run_at: later(60) })])

    const { error } = await run(store, "run", { user_id: "user_2", role: "owner", manager: true })

    expect(error?.message).toBe("ai.action_not_found")
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("cancels one's own plan before it runs: nothing changes, ever", async () => {
    const store = fakeStore([scheduled({ run_at: later(60) })])

    const { result } = await run(store, "cancel")
    const late = await run(store, "run", { by: "scheduler" })

    expect(result?.row.status).toBe("cancelled")
    expect((result?.message?.blocks[0] as { text: string }).text).toBe(
      "Plan iptal edildi; hiçbir şey değişmedi."
    )
    expect(late.error).not.toBeNull()
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("lets an owner or admin cancel another's plan, the reply going to its conversation", async () => {
    const store = fakeStore([scheduled({ run_at: later(60) })])

    const { result } = await run(store, "cancel", {
      user_id: "user_2",
      role: "admin",
      manager: true,
    })

    expect(result?.row.status).toBe("cancelled")
    expect(store.appendReply).toHaveBeenCalledWith("user_1", "aichat_1", expect.anything())
  })

  it("refuses another's plan to anyone else, and another's unplanned card even to a manager", async () => {
    const store = fakeStore([scheduled({ run_at: later(60) })])
    const plain = fakeStore([rowOf()])

    const other = await run(store, "cancel", { user_id: "user_2", role: "operations" })
    const unplanned = await run(plain, "cancel", {
      user_id: "user_2",
      role: "owner",
      manager: true,
    })

    expect(other.error?.message).toBe("ai.action_not_found")
    expect(unplanned.error?.message).toBe("ai.action_not_found")
    expect(store.byId.get(rowOf().id)?.status).toBe("scheduled")
  })
})
