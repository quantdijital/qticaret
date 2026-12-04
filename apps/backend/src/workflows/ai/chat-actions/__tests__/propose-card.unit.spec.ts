import type { MedusaContainer } from "@medusajs/framework/types"
import { actionBlockOf, withActionStates } from "../../../../lib/ai/chat/actions/block"
import type { ActionRow } from "../../../../lib/ai/chat/actions/block"
import { withActions } from "../../../../lib/ai/chat/actions/reply"
import { MAX_PREVIEW_ROWS } from "../../../../lib/ai/chat/actions/types"
import { TurnData } from "../../../../lib/ai/chat/datasets"
import type { ChatToolContext } from "../../../../lib/ai/chat/tools/types"
import type { StaffRole } from "../../../../lib/staff/permissions"
import { chatToolsFor } from "../../chat-tools"
import { proposeActionTool } from "../../chat-tools/propose"
import { ACTION_DEFS, mayRun } from "../registry"

/**
 * adr/0093 Ek 2026-12-04: the model only proposes; the card the person
 * sees is the server's, and shows the row's state as it stands.
 */

// A link is defined against the running app's modules; its query name is all that is read here
jest.mock("../../../../links/product-brand", () => ({
  __esModule: true,
  default: { entryPoint: "product_brand" },
}))

const MINUTE = 60_000

const contextOf = (
  role: StaffRole,
  turn = new TurnData(),
  plan: "active" | "restricted" | "suspended" | null = null
): ChatToolContext => ({
  role,
  locale: "tr",
  screens: [],
  // The control plane read by the plan check: unmanaged (open) unless a status is given
  scope: {
    resolve: () => ({
      planState: () =>
        Promise.resolve(plan === null ? { managed: false } : { managed: true, status: plan }),
    }),
  } as unknown as MedusaContainer,
  turn,
  resultBudget: 10_000,
  user_id: "user_1",
  zone: "Europe/Istanbul",
})

const draft = {
  kind: "content.create_draft",
  params: { kind: "post", title: "Bıçak bakımı", paragraphs: ["Kuru ve temiz tutun."] },
}

const modelOf = (output: { model: unknown }) => output.model as Record<string, unknown>

describe("propose_action", () => {
  it("is offered to the roles that write, never to read-only", () => {
    const none = new Set<string>()
    const ids = (role: StaffRole) => chatToolsFor(role, none).map((tool) => tool.id)

    expect(ids("owner")).toContain("propose_action")
    expect(ids("readonly")).not.toContain("propose_action")
  })

  it("keeps a card for the reply and writes nothing", async () => {
    const turn = new TurnData()

    const output = await proposeActionTool.run(contextOf("owner", turn), draft)

    expect(modelOf(output)["prepared"]).toBe("content.create_draft")
    expect(turn.actions).toHaveLength(1)
    expect(turn.actions[0]?.id).toMatch(/^aiact_/)
    expect(turn.actions[0]?.payload).toMatchObject({ title: "Bıçak bakımı" })
  })

  it("prepares as the person asking, and takes no time on a kind that runs only on approval", async () => {
    const def = ACTION_DEFS["content.create_draft"]
    if (def === undefined) {
      throw new Error("content.create_draft is registered")
    }
    const propose = jest.spyOn(def, "propose")

    await proposeActionTool.run(contextOf("owner"), draft)
    const timed = await proposeActionTool.run(contextOf("owner"), {
      ...draft,
      run_at: "2030-01-01T09:00",
    })

    // Ek "Planlı eylemler": the actor's own id, as their click would write (no longer "")
    expect(propose).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user_1" }),
      expect.anything()
    )
    expect(propose).toHaveBeenCalledTimes(1)
    expect(modelOf(timed)["error"]).toBe("schedule_not_supported")
    propose.mockRestore()
  })

  it("never prepares what the chat does not do, and says where it is done", async () => {
    const turn = new TurnData()

    const output = await proposeActionTool.run(contextOf("owner", turn), {
      kind: "products.delete",
      params: { target: { all: true } },
    })

    expect(modelOf(output)).toMatchObject({ error: "not_supported_by_design", screen: "products" })
    expect(turn.actions).toHaveLength(0)
  })

  it("refuses an unknown kind, bad parameters and a role the panel would refuse", async () => {
    const unknown = await proposeActionTool.run(contextOf("owner"), {
      kind: "shop.burn",
      params: {},
    })
    const bad = await proposeActionTool.run(contextOf("owner"), {
      kind: "content.create_draft",
      params: { kind: "post", title: "x" },
    })
    const role = await proposeActionTool.run(contextOf("readonly"), draft)

    expect(modelOf(unknown)["error"]).toBe("unknown_kind")
    expect(modelOf(bad)["error"]).toBe("invalid_params")
    expect(modelOf(role)["error"]).toBe("not_allowed_for_role")
  })

  it("prepares no card a restricted or suspended shop could not run (adr/0061 §5.5)", async () => {
    const turn = new TurnData()

    const restricted = await proposeActionTool.run(contextOf("owner", turn, "restricted"), draft)
    const suspended = await proposeActionTool.run(contextOf("owner", turn, "suspended"), draft)
    const active = await proposeActionTool.run(contextOf("owner", turn, "active"), draft)

    expect(modelOf(restricted)["error"]).toBe("plan_restricted")
    expect(modelOf(suspended)["error"]).toBe("plan_restricted")
    expect(modelOf(active)["prepared"]).toBe("content.create_draft")
    expect(turn.actions).toHaveLength(1)
  })

  it("prepares at most two cards a turn", async () => {
    const turn = new TurnData()
    await proposeActionTool.run(contextOf("owner", turn), draft)
    await proposeActionTool.run(contextOf("owner", turn), draft)

    const third = await proposeActionTool.run(contextOf("owner", turn), draft)

    expect(modelOf(third)["error"]).toBe("too_many_actions_this_turn")
    expect(turn.actions).toHaveLength(2)
  })

  it("keeps no card wider than the row cap, and tells the model to narrow it", async () => {
    const def = ACTION_DEFS["content.create_draft"]
    if (def === undefined) {
      throw new Error("content.create_draft is not defined")
    }
    const rows = Array.from({ length: MAX_PREVIEW_ROWS + 1 }, () => ({ product: "Ürün" }))
    jest.spyOn(def, "propose").mockResolvedValueOnce({
      ok: true,
      proposal: {
        payload: {},
        preview: {
          summary: "",
          fields: [],
          table: { columns: [{ key: "product", label: "Ürün", format: "text" }], rows },
          counts: { targets: 1, changed: 1, unchanged: 0, skipped: 0 },
          warnings: [],
          body: null,
          reversible: true,
          screen: null,
          target: null,
        },
      },
    })
    const turn = new TurnData()

    const output = await proposeActionTool.run(contextOf("owner", turn), draft)

    expect(modelOf(output)).toMatchObject({ error: "too_many_rows", count: MAX_PREVIEW_ROWS + 1 })
    expect(turn.actions).toEqual([])
  })

  it("asks each kind's panel route of the role", () => {
    const prices = ACTION_DEFS["products.update_prices"]
    const promotion = ACTION_DEFS["promotions.create_code"]

    expect(prices && mayRun("owner", prices)).toBe(true)
    expect(prices && mayRun("readonly", prices)).toBe(false)
    expect(promotion && mayRun("readonly", promotion)).toBe(false)
    expect(Object.keys(ACTION_DEFS)).toHaveLength(12)
  })
})

const rowOf = (fields: Partial<ActionRow> = {}): ActionRow => ({
  id: "aiact_1",
  user_id: "user_1",
  conversation_id: "aichat_1",
  message_id: "aimsg_1",
  kind: "products.update_prices",
  locale: "tr",
  payload: {},
  preview: {
    summary: "25 ürünün fiyatı artacak.",
    fields: [],
    table: {
      columns: [{ key: "product", label: "Ürün", format: "text" }],
      rows: Array.from({ length: 25 }, (_, index) => ({ product: `Ürün ${String(index)}` })),
    },
    counts: { targets: 25, changed: 25, unchanged: 0, skipped: 0 },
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
  run_at: null,
  revert_at: null,
  ran_at: null,
  reminded_at: null,
  approved_at: null,
  created_at: new Date(),
  updated_at: new Date(),
  ...fields,
})

describe("the action card", () => {
  const now = new Date()

  it("carries the first 20 rows and the count of all", () => {
    const card = actionBlockOf(rowOf(), [], now)

    expect(card.table?.rows).toHaveLength(20)
    expect(card.table?.total_rows).toBe(25)
    expect(card.title).toBe("Fiyat güncelleme")
  })

  it("reads a proposal past its time as expired", () => {
    const card = actionBlockOf(rowOf({ expires_at: new Date(now.getTime() - MINUTE) }), [], now)

    expect(card.status).toBe("expired")
  })

  it("offers undo only while its window is open", () => {
    const open = actionBlockOf(
      rowOf({ status: "done", undo_until: new Date(now.getTime() + MINUTE) }),
      [],
      now
    )
    const closed = actionBlockOf(
      rowOf({ status: "done", undo_until: new Date(now.getTime() - MINUTE) }),
      [],
      now
    )

    expect(open.undo_until).not.toBeNull()
    expect(closed.undo_until).toBeNull()
  })

  it("names a failure in the person's words", () => {
    const card = actionBlockOf(rowOf({ status: "failed", error_code: "ai.action_stale" }), [], now)

    expect(card.error?.code).toBe("ai.action_stale")
    expect(card.error?.message).not.toBe("ai.action_stale")
  })

  it("is brought to its row's state, and left out when its row is gone", () => {
    const card = actionBlockOf(rowOf(), [], now)
    const rows = new Map([["aiact_1", rowOf({ status: "done" })]])

    expect(withActionStates([card], rows, [], now)[0]).toMatchObject({ status: "done" })
    expect(withActionStates([card], new Map(), [], now)).toEqual([])
  })

  it("goes under the reply, and not at all when the gate replaced the reply", async () => {
    const turn = new TurnData()
    await proposeActionTool.run(contextOf("owner", turn), draft)
    const reply = {
      blocks: [{ type: "text" as const, text: "Taslağı hazırladım." }],
      context: { text: "Taslağı hazırladım." },
      problems: [],
    }

    const kept = withActions(reply, turn, [], "tr", "user_1", now)
    const refused = withActions({ ...reply, problems: ["link"] }, turn, [], "tr", "user_1", now)

    expect(kept.reply.blocks.map((block) => block.type)).toEqual(["text", "action"])
    expect(kept.actions).toHaveLength(1)
    expect(refused.actions).toEqual([])
  })
})
