import { asValue } from "@medusajs/framework/awilix"
import { createMedusaContainer } from "@medusajs/framework/utils"
import type { ActionRow } from "../../../../lib/ai/chat/actions/block"
import type {
  ActionKindDef,
  ActionOutcome,
  ActionStatus,
  ExecOutcome,
  Stale,
} from "../../../../lib/ai/chat/actions/types"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { StaffRole } from "../../../../lib/staff/permissions"
import { AI_CHAT_MODULE } from "../../../../modules/ai-chat"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import type * as Registry from "../registry"
import type { ActionOp } from "../steps"
import { chatActionWorkflow } from "../workflow"

/**
 * adr/0093 Ek 2026-12-04: an action runs only on its person's click, once,
 * in time, with their role asked again; a moved target writes nothing.
 * The real workflow, with the store and the kind faked.
 */

const mockExecute = jest.fn<Promise<ExecOutcome | Stale>, []>()
const mockUndo = jest.fn<Promise<ActionOutcome>, []>()

jest.mock("../registry", () => {
  const actual = jest.requireActual<typeof Registry>("../registry")
  const def: Pick<ActionKindDef, "kind" | "permission" | "undoable" | "execute" | "undo"> = {
    kind: "products.update_prices",
    permission: ["POST", "/admin/products/:id"],
    undoable: true,
    execute: () => mockExecute(),
    undo: () => mockUndo(),
  }
  return {
    ...actual,
    actionDefOf: (kind: string) => (kind === "products.update_prices" ? def : null),
  }
})

const MINUTE = 60_000

function rowOf(fields: Partial<ActionRow> = {}): ActionRow {
  return {
    id: "aiact_01JTESTACTION0000000000001",
    user_id: "user_1",
    conversation_id: "aichat_1",
    message_id: "aimsg_1",
    kind: "products.update_prices",
    locale: "tr",
    payload: { rule: { mode: "percent", value: 10 } },
    preview: {
      summary: "2 ürünün fiyatı %10 artacak.",
      fields: [],
      table: null,
      counts: { targets: 2, changed: 2, unchanged: 0, skipped: 0 },
      warnings: [],
      body: null,
      reversible: true,
      screen: "products",
      target: null,
    },
    status: "proposed",
    result: null,
    error_code: null,
    expires_at: new Date(Date.now() + 10 * MINUTE),
    undo_until: null,
    created_at: new Date(),
    ...fields,
  }
}

interface Move {
  from: ActionStatus
  to: ActionStatus
  now: Date
  unexpired?: boolean
  undoOpen?: boolean
}

/** The store's statements as they behave: owner-matched, conditional on the state. */
function fakeStore(rows: ActionRow[]) {
  const byId = new Map(rows.map((row) => [row.id, { ...row }]))
  const own = (userId: string, id: string) => {
    const row = byId.get(id)
    return row?.user_id === userId ? row : undefined
  }
  return {
    byId,
    actionFor: jest.fn((userId: string, id: string) => Promise.resolve(own(userId, id) ?? null)),
    claimAction: jest.fn((userId: string, id: string, move: Move) => {
      const row = own(userId, id)
      const open =
        row?.status === move.from &&
        (move.unexpired !== true || new Date(row.expires_at).getTime() > move.now.getTime()) &&
        (move.undoOpen !== true ||
          (row.undo_until !== null && new Date(row.undo_until).getTime() > move.now.getTime()))
      if (row === undefined || !open) {
        return Promise.resolve(null)
      }
      row.status = move.to
      return Promise.resolve({ ...row })
    }),
    settleAction: jest.fn(
      (
        id: string,
        settle: {
          status: ActionStatus
          result?: ActionRow["result"]
          error_code?: string | null
          undo_until?: Date | null
        }
      ) => {
        const row = byId.get(id)
        if (row === undefined) {
          return Promise.resolve(null)
        }
        row.status = settle.status
        row.result = settle.result ?? row.result
        row.error_code = settle.error_code ?? null
        row.undo_until = settle.undo_until ?? null
        return Promise.resolve({ ...row })
      }
    ),
    appendReply: jest.fn(() => Promise.resolve({ id: "aimsg_2", created_at: new Date() })),
  }
}

const audit = { record: jest.fn(() => Promise.resolve(undefined)) }

function run(
  store: ReturnType<typeof fakeStore>,
  op: ActionOp,
  who: { user_id?: string; role?: StaffRole | null } = {}
) {
  const container = createMedusaContainer()
  container.register(AI_CHAT_MODULE, asValue(store))
  container.register(AUDIT_LOG_MODULE, asValue(audit))
  return chatActionWorkflow(container)
    .run({
      input: {
        user_id: who.user_id ?? "user_1",
        role: who.role === undefined ? "owner" : who.role,
        action_id: "aiact_01JTESTACTION0000000000001",
        op,
        audit: { actor_type: "user", actor_id: who.user_id ?? "user_1" },
        route: `POST /admin/ai/chat/actions/:id/${op}`,
      },
      throwOnError: true,
    })
    .then(
      ({ result }) => ({ result, error: null }),
      (error: unknown) => ({ result: null, error: error as Error })
    )
}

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

    expect(error?.message).toBe("ai.action_expired")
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

    expect(error?.message).toBe("ai.action_in_progress")
    expect(mockExecute).not.toHaveBeenCalled()
  })

  it("refuses one that is already running, cancelled or failed", async () => {
    for (const [status, key] of [
      ["confirmed", "ai.action_in_progress"],
      ["cancelled", "ai.action_not_open"],
      ["failed", "ai.action_not_open"],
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

    expect(error?.message).toBe("ai.action_undo_unavailable")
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
