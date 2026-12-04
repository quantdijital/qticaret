import type {
  ActionContext,
  ActionKindDef,
  ExecOutcome,
  Stale,
} from "../../../../lib/ai/chat/actions/types"
import { isConflictError } from "../../../../lib/errors"
import type * as Registry from "../registry"
import { SECOND_CONFIRM_REQUIRED, needsSecondConfirm } from "../claim"
import { ACTION_ID, MINUTE, fakeStore, rowOf, run } from "./action-fakes"

/**
 * PR #701 follow-up: the second question (a wide change, a link off the
 * shop) is the server's to ask too. A person's approve and "Şimdi uygula"
 * on such a card need `confirm_twice`; the minute job does not ask again.
 * The real workflow, with the store and the kind faked.
 */

const mockExecute = jest.fn<Promise<ExecOutcome | Stale>, [ActionContext]>()

jest.mock("../registry", () => {
  const actual = jest.requireActual<typeof Registry>("../registry")
  const def: Pick<ActionKindDef, "kind" | "permission" | "undoable" | "execute"> = {
    kind: "products.update_prices",
    permission: ["POST", "/admin/products/:id"],
    undoable: true,
    execute: (context) => mockExecute(context),
  }
  return {
    ...actual,
    actionDefOf: (kind: string) => (kind === "products.update_prices" ? def : null),
  }
})

const DONE: ExecOutcome = { text: "Uygulandı.", changed: 2, failed: 0, undo: { written: [] } }

/** A card the server asks twice about: its preview carries a wide or an off-shop warning. */
const asking = (code: string, fields: Parameters<typeof rowOf>[0] = {}) => {
  const plain = rowOf()
  return rowOf({
    ...fields,
    preview: { ...plain.preview, warnings: [{ code, text: "Dikkat" }] },
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  mockExecute.mockResolvedValue(DONE)
})

describe("needsSecondConfirm", () => {
  const wide = asking("all_products")

  it("asks a person's approve and run-now of a card with a second question", () => {
    for (const op of ["confirm", "run"] as const) {
      expect(needsSecondConfirm(wide, { op, by: "person" })).toBe(true)
      expect(needsSecondConfirm(wide, { op, by: "person", confirm_twice: false })).toBe(true)
      expect(needsSecondConfirm(wide, { op, by: "person", confirm_twice: true })).toBe(false)
    }
  })

  it("never the job, a cancel or an undo, nor a card asked once", () => {
    expect(needsSecondConfirm(wide, { op: "run", by: "scheduler" })).toBe(false)
    expect(needsSecondConfirm(wide, { op: "cancel", by: "person" })).toBe(false)
    expect(needsSecondConfirm(wide, { op: "undo", by: "person" })).toBe(false)
    expect(needsSecondConfirm(rowOf(), { op: "confirm", by: "person" })).toBe(false)
  })

  it("covers every warning the card asks twice for", () => {
    for (const code of ["large_change", "all_products", "external_link"]) {
      expect(needsSecondConfirm(asking(code), { op: "confirm", by: "person" })).toBe(true)
    }
  })
})

describe("approving a card that asks twice", () => {
  it("without the answer: 409 with its key, nothing run, still waiting", async () => {
    const store = fakeStore([asking("external_link")])

    const { error } = await run(store, "confirm")

    expect(isConflictError(error)).toBe(true)
    expect((error as { safeMessage?: string } | null)?.safeMessage).toBe(SECOND_CONFIRM_REQUIRED)
    expect(mockExecute).not.toHaveBeenCalled()
    expect(store.byId.get(ACTION_ID)?.status).toBe("proposed")
  })

  it("with the answer: runs", async () => {
    const store = fakeStore([asking("large_change")])

    const { result, error } = await run(store, "confirm", { confirm_twice: true })

    expect(error).toBeNull()
    expect(mockExecute).toHaveBeenCalledTimes(1)
    expect(result?.row.status).toBe("done")
  })

  it("a planned one: Şimdi uygula asks again, the job at its time does not", async () => {
    const due = { status: "scheduled" as const, run_at: new Date(Date.now() - MINUTE) }
    const store = fakeStore([asking("all_products", due)])

    const bare = await run(store, "run")
    expect((bare.error as { safeMessage?: string } | null)?.safeMessage).toBe(
      SECOND_CONFIRM_REQUIRED
    )
    expect(mockExecute).not.toHaveBeenCalled()

    const job = await run(store, "run", { by: "scheduler" })
    expect(job.error).toBeNull()
    expect(mockExecute).toHaveBeenCalledTimes(1)
  })

  it("Şimdi uygula with the answer runs", async () => {
    const later = { status: "scheduled" as const, run_at: new Date(Date.now() + 60 * MINUTE) }
    const store = fakeStore([asking("external_link", later)])

    const { error } = await run(store, "run", { confirm_twice: true })

    expect(error).toBeNull()
    expect(mockExecute).toHaveBeenCalledTimes(1)
  })
})
