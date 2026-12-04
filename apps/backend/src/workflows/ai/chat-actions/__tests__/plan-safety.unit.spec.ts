import type {
  ActionContext,
  ActionKindDef,
  ActionOutcome,
  ExecOutcome,
  Stale,
} from "../../../../lib/ai/chat/actions/types"
import type * as Registry from "../registry"
import { ACTION_ID, MINUTE, fakeStore, notifications, rowOf, run } from "./action-fakes"

/**
 * PR #697 review (adr/0093 Ek 2026-12-05 §10): a return to the way it was
 * is the safe way and never silently vanishes; a forward plan in doubt
 * does not run. The real workflow, the store and the kind faked.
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
const DAY = 24 * 60 * MINUTE
const later = (minutes: number) => new Date(Date.now() + minutes * MINUTE)

/** The alerts written, as [kind, receiver]. */
const alerts = () =>
  (
    notifications.createNotifications.mock.calls as unknown as [
      { trigger_type: string; receiver_id?: string | null },
    ][]
  ).map(([each]) => [each.trigger_type, each.receiver_id ?? null])

/** A change made, its planned return due `ago` minutes back. */
const toReturn = (ago: number, fields: Parameters<typeof rowOf>[0] = {}) =>
  rowOf({
    status: "done",
    ran_at: later(-ago - 60),
    revert_at: later(-ago),
    result: { undo: UNDO },
    ...fields,
  })

const scheduled = (fields: Parameters<typeof rowOf>[0] = {}) =>
  rowOf({ status: "scheduled", run_at: later(-1), approved_at: later(-60), ...fields })

beforeEach(() => {
  jest.clearAllMocks()
  mockExecute.mockResolvedValue({ text: "Güncellendi.", changed: 2, failed: 0, undo: UNDO })
  mockUndo.mockResolvedValue({ text: "Geri alındı.", changed: 2, failed: 0 })
})

describe("a planned return (review O1)", () => {
  it("runs whatever its approver's role now: none, or one that could not make the change", async () => {
    for (const role of [null, "readonly"] as const) {
      jest.clearAllMocks()
      const store = fakeStore([toReturn(1)])

      const { result } = await run(store, "revert", { by: "scheduler", role })

      expect(result?.row.status).toBe("undone")
      expect(mockUndo).toHaveBeenCalledWith(expect.anything(), expect.anything(), UNDO)
    }
  })

  it("runs late, within a week; the approver gone, the team is told it was made", async () => {
    const store = fakeStore([toReturn((2 * DAY) / MINUTE)])

    const { result } = await run(store, "revert", { by: "scheduler", role: null })

    expect(result?.row.status).toBe("undone")
    expect(alerts()).toEqual([["ai.action_team_reverted", null]])
  })

  it("past a week makes nothing, and the approver and the team are told", async () => {
    const store = fakeStore([toReturn((8 * DAY) / MINUTE)])

    const { result } = await run(store, "revert", { by: "scheduler", role: "admin" })

    expect(mockUndo).not.toHaveBeenCalled()
    expect(result?.row).toMatchObject({ status: "done", error_code: "ai.action_missed" })
    expect(result?.row.revert_at).toBeNull()
    expect(alerts()).toEqual([
      ["ai.action_revert_failed", "user_1"],
      ["ai.action_team_revert_failed", null],
    ])
  })

  it("made in part (records moved meanwhile): the approver and the team are told it was not whole (PR #701 D4)", async () => {
    mockUndo.mockResolvedValueOnce({ text: "Kısmen geri alındı.", changed: 1, failed: 1 })
    const store = fakeStore([toReturn(1)])

    await run(store, "revert", { by: "scheduler", role: "admin" })

    expect(alerts()).toEqual([
      ["ai.action_revert_failed", "user_1"],
      ["ai.action_team_revert_failed", null],
    ])
  })

  it("runs with the shop's assistant switched off (review D3)", async () => {
    const store = fakeStore([toReturn(1)])

    const { result } = await run(store, "revert", { by: "scheduler", feature: false })

    expect(result?.row.status).toBe("undone")
  })
})

describe("a forward plan in doubt does not run", () => {
  it("still asks its approver's role", async () => {
    const store = fakeStore([scheduled()])

    const { result } = await run(store, "run", { by: "scheduler", role: "readonly" })

    expect(mockExecute).not.toHaveBeenCalled()
    expect(result?.row.error_code).toBe("ai.action_forbidden_at_run")
  })

  it("past its window runs nothing", async () => {
    const store = fakeStore([scheduled({ run_at: later(-7 * 60) })])

    const { result } = await run(store, "run", { by: "scheduler" })

    expect(mockExecute).not.toHaveBeenCalled()
    expect(result?.row).toMatchObject({ status: "failed", error_code: "ai.action_missed" })
  })

  it("its return's time passed too: applies nothing, so nothing is put back at once (review D2)", async () => {
    const store = fakeStore([scheduled({ run_at: later(-30), revert_at: later(-5) })])

    const { result } = await run(store, "run", { by: "scheduler" })

    expect(mockExecute).not.toHaveBeenCalled()
    expect(result?.row).toMatchObject({ status: "failed", error_code: "ai.action_missed" })
    expect(result?.row.revert_at).toBeNull()
  })

  it("does not run with the shop's assistant switched off (review D3)", async () => {
    const store = fakeStore([scheduled()])

    const { result } = await run(store, "run", { by: "scheduler", feature: false })

    expect(mockExecute).not.toHaveBeenCalled()
    expect(result?.row).toMatchObject({ status: "failed", error_code: "ai.action_feature_off" })
  })

  it("does not run once the shop is restricted or suspended (adr/0061 §5.5)", async () => {
    const restricted = fakeStore([scheduled()])
    const suspended = fakeStore([scheduled()])

    const first = await run(restricted, "run", { by: "scheduler", plan: "restricted" })
    const second = await run(suspended, "run", { by: "scheduler", plan: "suspended" })

    expect(mockExecute).not.toHaveBeenCalled()
    expect(first.result?.row).toMatchObject({ status: "failed", error_code: "plan.restricted" })
    expect(second.result?.row).toMatchObject({
      status: "failed",
      error_code: "plan.restricted_suspended",
    })
  })

  it("runs on an active managed shop", async () => {
    const store = fakeStore([scheduled()])

    const { result } = await run(store, "run", { by: "scheduler", plan: "active" })

    expect(mockExecute).toHaveBeenCalledTimes(1)
    expect(result?.row.status).toBe("done")
  })
})

describe("a planned return on a restricted shop", () => {
  it("still puts the change back (#697: a temporary change never stays)", async () => {
    const store = fakeStore([toReturn(1)])

    const { result } = await run(store, "revert", { by: "scheduler", plan: "suspended" })

    expect(mockUndo).toHaveBeenCalledTimes(1)
    expect(result?.row.status).toBe("undone")
  })
})

describe("a run that failed after writing part of its rows", () => {
  const halfway = () =>
    mockExecute.mockImplementationOnce(async (context) => {
      await context.progress?.(UNDO)
      throw new Error("down mid-way")
    })

  it("keeps its planned return for what it wrote, and the return later puts it back", async () => {
    halfway()
    const store = fakeStore([scheduled({ revert_at: later(60) })])

    const { result } = await run(store, "run", { by: "scheduler" })

    expect(result?.row).toMatchObject({ status: "failed", undo_until: null })
    expect(result?.row.revert_at).not.toBeNull()
    expect(result?.row.result?.undo).toEqual(UNDO)
    const reply = (
      store.appendReply.mock.calls[0] as unknown as [string, string, { blocks: { text: string }[] }]
    )[2]
    expect(reply.blocks[0]?.text).toContain("planlanan dönüş saatinde")

    const row = store.byId.get(ACTION_ID)
    if (row !== undefined) {
      row.revert_at = later(-1)
    }
    const back = await run(store, "revert", { by: "scheduler" })

    expect(back.result?.row.status).toBe("undone")
    expect(mockUndo).toHaveBeenCalledWith(expect.anything(), expect.anything(), UNDO)
  })

  it("with no return planned: Geri al for the usual window", async () => {
    halfway()
    const store = fakeStore([scheduled()])

    const { result } = await run(store, "run", { by: "scheduler" })

    expect(result?.row.status).toBe("failed")
    expect(result?.row.undo_until).not.toBeNull()
    expect(result?.row.revert_at).toBeNull()
  })
})

describe("cancelling a planned return (review O2)", () => {
  const ahead = () =>
    rowOf({ status: "done", ran_at: later(-5), revert_at: later(60), result: { undo: UNDO } })

  it("is its approver's while their role still makes the change", async () => {
    const store = fakeStore([ahead()])

    const { result, error } = await run(store, "cancel_revert", { role: "admin", manager: false })

    expect(error).toBeNull()
    expect(result?.row.revert_at).toBeNull()
  })

  it("is refused to an approver whose role no longer makes it: the change does not stay for good", async () => {
    const store = fakeStore([ahead()])

    const { error } = await run(store, "cancel_revert", { role: "readonly" })

    expect(error?.message).toBe("ai.action_forbidden")
    expect(store.byId.get(ACTION_ID)?.revert_at).not.toBeNull()
  })

  it("is an owner's or an admin's on another's plan, the approver told", async () => {
    const store = fakeStore([ahead()])

    const { error } = await run(store, "cancel_revert", {
      user_id: "user_2",
      role: "admin",
      manager: true,
    })

    expect(error).toBeNull()
    expect(alerts()).toEqual([["ai.action_revert_cancelled", "user_1"]])
  })

  it("writes nothing to an approver who left the team (review Y3)", async () => {
    const store = fakeStore([ahead()])

    const { error } = await run(store, "cancel_revert", {
      user_id: "user_2",
      role: "admin",
      manager: true,
      approverLeft: true,
    })

    expect(error).toBeNull()
    expect(store.byId.get(ACTION_ID)?.revert_at).toBeNull()
    expect(alerts()).toEqual([])
  })

  it("is no one else's", async () => {
    const store = fakeStore([ahead()])

    const { error } = await run(store, "cancel_revert", { user_id: "user_2", role: "operations" })

    expect(error).not.toBeNull()
    expect(store.byId.get(ACTION_ID)?.revert_at).not.toBeNull()
  })
})

describe("an owner or an admin cancelling another's plan (review D7)", () => {
  it("tells its approver", async () => {
    const store = fakeStore([scheduled({ run_at: later(60) })])

    const { error } = await run(store, "cancel", {
      user_id: "user_2",
      role: "admin",
      manager: true,
    })

    expect(error).toBeNull()
    expect(store.byId.get(ACTION_ID)?.status).toBe("cancelled")
    expect(alerts()).toEqual([["ai.action_cancelled", "user_1"]])
  })

  it("tells no one when it is one's own", async () => {
    const store = fakeStore([scheduled({ run_at: later(60) })])

    await run(store, "cancel")

    expect(notifications.createNotifications).not.toHaveBeenCalled()
  })
})
