import type {
  ActionContext,
  ActionKindDef,
  ActionOutcome,
  ExecOutcome,
  Stale,
} from "../../../../lib/ai/chat/actions/types"
import { STUCK_MS, UNDO_TTL_MS } from "../../../../lib/ai/chat/actions/types"
import type * as Registry from "../registry"
import { ACTION_ID, MINUTE, audit, fakeStore, rowOf, run } from "./action-fakes"

/**
 * PR #688 review O1, D5: a run cut short keeps what it wrote and stays
 * undoable; a run with no sign of life reads as failed, interrupted; the
 * audit entry names the record made and what an undo would take back.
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

const LINE = { product_id: "prod_1", variant_id: "variant_1", before: 100, after: 110 }

beforeEach(() => {
  jest.clearAllMocks()
  mockUndo.mockResolvedValue({ text: "Fiyatlar geri alındı.", changed: 1, failed: 0 })
})

describe("a confirm that fails mid-way", () => {
  it("keeps what it wrote on the row, settles failed and offers undo with a reply that says so", async () => {
    mockExecute.mockImplementationOnce(async (context) => {
      await context.progress?.({ lines: [LINE] })
      throw new Error("db down")
    })
    const store = fakeStore([rowOf()])

    const { result } = await run(store, "confirm")

    expect(store.saveProgress).toHaveBeenCalledWith(ACTION_ID, { lines: [LINE] })
    expect(result?.row.status).toBe("failed")
    expect(result?.row.error_code).toBe("ai.action_failed")
    expect(result?.row.result).toEqual({ undo: { lines: [LINE] }, ran_by: "person" })
    expect(result?.row.undo_until).not.toBeNull()
    expect(result?.message?.blocks[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining("Geri al") as unknown,
    })
  })

  it("is undone from the failed state; the undo only beats as a sign of life", async () => {
    mockExecute.mockImplementationOnce(async (context) => {
      await context.progress?.({ lines: [LINE] })
      throw new Error("db down")
    })
    mockUndo.mockImplementationOnce(async (context) => {
      await context.progress?.({ anything: true })
      return { text: "Fiyatlar geri alındı.", changed: 1, failed: 0 }
    })
    const store = fakeStore([rowOf()])
    await run(store, "confirm")

    const { result, error } = await run(store, "undo")

    expect(error).toBeNull()
    expect(result?.row.status).toBe("undone")
    expect(store.touchAction).toHaveBeenCalledWith(ACTION_ID)
    expect(store.saveProgress).toHaveBeenCalledTimes(1)
  })

  it("goes back to failed, without undo, when the undo takes nothing back", async () => {
    mockUndo.mockResolvedValueOnce({ text: "", changed: 0, failed: 1 })
    const store = fakeStore([
      rowOf({
        status: "failed",
        error_code: "ai.action_failed",
        result: { undo: { lines: [LINE] } },
        undo_until: new Date(Date.now() + MINUTE),
      }),
    ])

    const { result, error } = await run(store, "undo")

    expect(error).toBeNull()
    expect(result?.error).toBe("ai.action_undo_unavailable")
    expect(result?.row.status).toBe("failed")
    expect(result?.row.undo_until).toBeNull()
    expect(result?.message).not.toBeNull()
  })

  it("offers no undo when it failed before writing anything", async () => {
    mockExecute.mockRejectedValueOnce(new Error("db down"))
    const store = fakeStore([rowOf()])

    const { result } = await run(store, "confirm")

    expect(result?.row.status).toBe("failed")
    expect(result?.row.undo_until).toBeNull()
  })
})

describe("a run with no sign of life", () => {
  const stuckAt = () => new Date(Date.now() - STUCK_MS - MINUTE)

  it("is written failed, interrupted, and undone from what it kept", async () => {
    const updatedAt = stuckAt()
    const store = fakeStore([
      rowOf({ status: "confirmed", updated_at: updatedAt, result: { undo: { lines: [LINE] } } }),
    ])

    const { result, error } = await run(store, "undo")

    expect(error).toBeNull()
    expect(store.failStuck).toHaveBeenCalledWith("user_1", ACTION_ID, {
      cutoff: expect.any(Date) as unknown,
      undo_until: new Date(updatedAt.getTime() + STUCK_MS + UNDO_TTL_MS),
    })
    expect(mockUndo).toHaveBeenCalledTimes(1)
    expect(result?.row.status).toBe("undone")
  })

  it("is not confirmed again", async () => {
    const store = fakeStore([rowOf({ status: "confirmed", updated_at: stuckAt() })])

    const { error } = await run(store, "confirm")

    expect(error?.message).toBe("conflict: ai.action_not_open")
    expect(store.byId.get(ACTION_ID)?.status).toBe("failed")
    expect(store.byId.get(ACTION_ID)?.error_code).toBe("ai.action_interrupted")
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("cannot be undone when it kept nothing", async () => {
    const store = fakeStore([rowOf({ status: "confirmed", updated_at: stuckAt() })])

    const { error } = await run(store, "undo")

    expect(error?.message).toBe("conflict: ai.action_undo_unavailable")
    expect(mockUndo).not.toHaveBeenCalled()
  })

  it("is still running while it beats within the limit", async () => {
    const store = fakeStore([
      rowOf({ status: "confirmed", updated_at: new Date(Date.now() - STUCK_MS + MINUTE) }),
    ])

    const { error } = await run(store, "undo")

    expect(error?.message).toBe("conflict: ai.action_undo_unavailable")
    expect(store.failStuck).not.toHaveBeenCalled()
  })
})

describe("the click's audit entry", () => {
  it("names the record made and counts what an undo would take back", async () => {
    mockExecute.mockResolvedValueOnce({
      text: "Kod oluşturuldu.",
      changed: 1,
      failed: 0,
      undo: { id: "promo_1", lines: [LINE, LINE] },
      target: { type: "promotion", id: "promo_1" },
    })
    const store = fakeStore([rowOf()])

    await run(store, "confirm")

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: expect.objectContaining({
          target: { type: "promotion", id: "promo_1" },
          undo: { id: "promo_1", lines: { count: 2 } },
        }) as unknown,
      })
    )
  })
})
