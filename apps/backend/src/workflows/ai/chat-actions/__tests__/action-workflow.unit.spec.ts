import type {
  ActionContext,
  ActionKindDef,
  ActionOutcome,
  ExecOutcome,
  Stale,
} from "../../../../lib/ai/chat/actions/types"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type * as Registry from "../registry"
import { MINUTE, audit, fakeStore, rowOf, run } from "./action-fakes"

/**
 * adr/0093 Ek 2026-12-04: an action runs only on its person's click, once,
 * in time, with their role asked again; a moved target writes nothing.
 * The real workflow, with the store and the kind faked.
 */

const mockExecute = jest.fn<Promise<ExecOutcome | Stale>, [ActionContext]>()
const mockUndo = jest.fn<Promise<ActionOutcome>, [ActionContext]>()

jest.mock("../registry", () => {
  const actual = jest.requireActual<typeof Registry>("../registry")
  const def: Pick<ActionKindDef, "kind" | "permission" | "undoable" | "execute" | "undo"> = {
    kind: "products.update_prices",
    permission: ["POST", "/admin/products/:id"],
    undoable: true,
    execute: (context) => mockExecute(context),
    undo: (context) => mockUndo(context),
  }
  return {
    ...actual,
    actionDefOf: (kind: string) => (kind === "products.update_prices" ? def : null),
  }
})
const DONE: ExecOutcome = {
  text: "2 ürünün fiyatı güncellendi.",
  changed: 2,
  failed: 0,
  undo: { written: [] },
}

beforeEach(() => {
  jest.clearAllMocks()
  mockExecute.mockResolvedValue(DONE)
  mockUndo.mockResolvedValue({ text: "Fiyatlar geri alındı.", changed: 2, failed: 0 })
})

describe("confirming a chat action", () => {
  it("runs the stored payload once, settles it done with an undo window, a reply and an audit entry", async () => {
    const store = fakeStore([rowOf()])

    const { result, error } = await run(store, "confirm")

    expect(error).toBeNull()
    expect(mockExecute).toHaveBeenCalledTimes(1)
    expect(result?.row.status).toBe("done")
    expect(result?.row.undo_until).not.toBeNull()
    expect(result?.message?.blocks[0]).toEqual({ type: "text", text: DONE.text })
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        resource_type: "ai_chat_action",
        changes: expect.objectContaining({
          via: "assistant",
          op: "confirm",
          changed: 2,
        }) as unknown,
      })
    )
  })

  it("answers a second click with the first outcome and runs nothing again", async () => {
    const store = fakeStore([rowOf()])
    await run(store, "confirm")

    const again = await run(store, "confirm")

    expect(again.error).toBeNull()
    expect(again.result?.row.status).toBe("done")
    expect(again.result?.message).toBeNull()
    expect(mockExecute).toHaveBeenCalledTimes(1)
    expect(audit.record).toHaveBeenCalledTimes(1)
  })

  it("reads another person's action as none", async () => {
    const store = fakeStore([rowOf()])

    const { error } = await run(store, "confirm", { user_id: "user_2" })

    expect(error?.message).toBe("ai.action_not_found")
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("refuses an expired card", async () => {
    const store = fakeStore([rowOf({ expires_at: new Date(Date.now() - MINUTE) })])

    const { error } = await run(store, "confirm")

    expect(error?.message).toBe("conflict: ai.action_expired")
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("asks the role again at the click", async () => {
    const store = fakeStore([rowOf()])

    const readonly = await run(store, "confirm", { role: "readonly" })
    const none = await run(store, "confirm", { role: null })

    expect(readonly.error?.message).toBe("ai.action_forbidden")
    expect(none.error?.message).toBe("ai.action_forbidden")
    expect(mockExecute).not.toHaveBeenCalled()
    expect(store.byId.get("aiact_01JTESTACTION0000000000001")?.status).toBe("proposed")
  })

  it("does not run when another click took it between the read and the claim", async () => {
    const store = fakeStore([rowOf()])
    store.claimAction.mockResolvedValueOnce(null)

    const { error } = await run(store, "confirm")

    expect(error?.message).toBe("conflict: ai.action_in_progress")
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("refuses one that is already running, cancelled or failed", async () => {
    for (const [status, key] of [
      ["confirmed", "conflict: ai.action_in_progress"],
      ["cancelled", "conflict: ai.action_not_open"],
      ["failed", "conflict: ai.action_not_open"],
    ] as const) {
      const store = fakeStore([rowOf({ status })])
      const { error } = await run(store, "confirm")
      expect(error?.message).toBe(key)
    }
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("writes nothing and gives no reply when the targets moved since the card", async () => {
    mockExecute.mockResolvedValueOnce(STALE)
    const store = fakeStore([rowOf()])

    const { result, error } = await run(store, "confirm")

    expect(error).toBeNull()
    expect(result?.error).toBe("ai.action_stale")
    expect(result?.row.status).toBe("failed")
    expect(result?.message).toBeNull()
    expect(store.appendReply).not.toHaveBeenCalled()
  })

  it("settles a failed run as failed with a reply that says so", async () => {
    mockExecute.mockRejectedValueOnce(new Error("db down"))
    const store = fakeStore([rowOf()])

    const { result } = await run(store, "confirm")

    expect(result?.row.status).toBe("failed")
    expect(result?.row.error_code).toBe("ai.action_failed")
    expect(result?.message?.blocks[0]).toMatchObject({ type: "text" })
  })
})

describe("cancelling and undoing a chat action", () => {
  it("cancels a proposal without running it", async () => {
    const store = fakeStore([rowOf()])

    const { result } = await run(store, "cancel")

    expect(result?.row.status).toBe("cancelled")
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("undoes a done action within its window", async () => {
    const store = fakeStore([rowOf()])
    await run(store, "confirm")

    const { result } = await run(store, "undo")

    expect(mockUndo).toHaveBeenCalledTimes(1)
    expect(result?.row.status).toBe("undone")
    expect(result?.row.result?.undo_outcome?.changed).toBe(2)
  })

  it("refuses an undo past its window", async () => {
    const store = fakeStore([
      rowOf({ status: "done", undo_until: new Date(Date.now() - MINUTE), result: { undo: {} } }),
    ])

    const { error } = await run(store, "undo")

    expect(error?.message).toBe("conflict: ai.action_undo_unavailable")
    expect(mockUndo).not.toHaveBeenCalled()
  })

  it("keeps the action done, without undo, when nothing could be taken back", async () => {
    mockUndo.mockResolvedValueOnce({ text: "Silinmedi.", changed: 0, failed: 1 })
    const store = fakeStore([rowOf()])
    await run(store, "confirm")

    const { result } = await run(store, "undo")

    expect(result?.error).toBe("ai.action_undo_unavailable")
    expect(result?.row.status).toBe("done")
    expect(result?.row.undo_until).toBeNull()
  })
})
