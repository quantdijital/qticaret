import { SUPPORT_ACTOR_PREFIX } from "@qticaret/types/control-plane"
import { asValue } from "@medusajs/framework/awilix"
import { Modules, createMedusaContainer } from "@medusajs/framework/utils"
import { AI_CHAT_MODULE } from "../../../../modules/ai-chat"
import { STAFF_ROLES_MODULE } from "../../../../modules/staff-roles"
import { SCHEDULER_ROUTE, approverRole, runDueActions } from "../scheduler"
import { MINUTE, rowOf } from "./action-fakes"

/**
 * adr/0093 Ek "Planlı eylemler": the minute job finds what is due and
 * hands each to the action workflow on its approver's behalf, with their
 * role read now; a wide change's approver is reminded once, ahead.
 */

const mockRun = jest.fn()

jest.mock("../workflow", () => ({
  chatActionWorkflow: () => ({ run: (input: unknown) => mockRun(input) as unknown }),
}))

const now = new Date("2026-12-12T06:00:00Z")
const wide = rowOf({
  id: "aiact_wide",
  status: "scheduled",
  run_at: new Date(now.getTime() + 40 * MINUTE),
  preview: { ...rowOf().preview, warnings: [{ code: "large_change", text: "Büyük değişiklik" }] },
})
const narrow = rowOf({ id: "aiact_narrow", status: "scheduled", run_at: wide.run_at })

function containerOf(input: {
  run?: { id: string; user_id: string }[]
  revert?: { id: string; user_id: string }[]
  remind?: (typeof wide)[]
  users?: string[]
  stuck?: (typeof wide)[]
}) {
  const reminded = new Set<string>()
  const store = {
    stuckPlans: jest.fn(() => Promise.resolve(input.stuck ?? [])),
    failStuck: jest.fn((_userId: string, id: string) => {
      const row = (input.stuck ?? []).find((each) => each.id === id)
      return Promise.resolve(
        row === undefined ? null : { ...row, status: "failed", error_code: "ai.action_interrupted" }
      )
    }),
    dueReminders: jest.fn(() => Promise.resolve(input.remind ?? [])),
    markReminded: jest.fn((id: string) => {
      const first = !reminded.has(id)
      reminded.add(id)
      return Promise.resolve(first)
    }),
    dueActions: jest.fn((kind: "run" | "revert") =>
      Promise.resolve((kind === "run" ? input.run : input.revert) ?? [])
    ),
  }
  const notifications = { createNotifications: jest.fn(() => Promise.resolve([])) }
  const users = input.users ?? ["user_1"]
  const container = createMedusaContainer()
  container.register(AI_CHAT_MODULE, asValue(store))
  container.register(Modules.NOTIFICATION, asValue(notifications))
  container.register(
    Modules.USER,
    asValue({
      listUsers: jest.fn((filter: { id: string }) =>
        filter.id === "user_unread"
          ? Promise.reject(new Error("users unread"))
          : Promise.resolve(users.includes(filter.id) ? [{ id: filter.id }] : [])
      ),
    })
  )
  container.register(
    STAFF_ROLES_MODULE,
    asValue({
      rolesOf: jest.fn((ids: string[]) =>
        Promise.resolve(new Map(ids.map((id) => [id, id === "user_ro" ? "readonly" : "admin"])))
      ),
    })
  )
  return { container, store, notifications }
}

beforeEach(() => {
  mockRun.mockReset()
  mockRun.mockResolvedValue({ result: {} })
})

describe("the minute job", () => {
  it("hands each due run and return to the workflow as the job, with the approver's role now", async () => {
    const { container } = containerOf({
      run: [{ id: "aiact_1", user_id: "user_1" }],
      revert: [{ id: "aiact_2", user_id: "user_ro" }],
      users: ["user_1", "user_ro"],
    })

    const result = await runDueActions(container, now)

    expect(result).toEqual({
      ran: ["aiact_1"],
      reverted: ["aiact_2"],
      reminded: [],
      skipped: [],
      interrupted: [],
    })
    expect(mockRun).toHaveBeenCalledWith({
      input: expect.objectContaining({
        action_id: "aiact_1",
        op: "run",
        by: "scheduler",
        user_id: "user_1",
        role: "admin",
        route: SCHEDULER_ROUTE,
      }) as unknown,
    })
    expect(mockRun).toHaveBeenCalledWith({
      input: expect.objectContaining({
        action_id: "aiact_2",
        op: "revert",
        role: "readonly",
      }) as unknown,
    })
  })

  it("counts one taken first by another run, or refused, as skipped and goes on", async () => {
    mockRun.mockRejectedValueOnce(new Error("ai.action_in_progress"))
    const { container } = containerOf({
      run: [
        { id: "aiact_1", user_id: "user_1" },
        { id: "aiact_3", user_id: "user_1" },
      ],
    })

    const result = await runDueActions(container, now)

    expect(result.skipped).toEqual(["aiact_1"])
    expect(result.ran).toEqual(["aiact_3"])
  })

  it("reminds the approver of a wide change once, about an hour ahead; a narrow one is not told", async () => {
    const { container, store, notifications } = containerOf({ remind: [wide, narrow] })

    const first = await runDueActions(container, now)
    const second = await runDueActions(container, now)

    expect(first.reminded).toEqual(["aiact_wide"])
    expect(second.reminded).toEqual([])
    expect(store.markReminded).toHaveBeenCalledWith("aiact_narrow", now)
    expect(notifications.createNotifications).toHaveBeenCalledTimes(1)
    expect(notifications.createNotifications).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger_type: "ai.action_reminder",
        receiver_id: "user_1",
        data: expect.objectContaining({
          run_at: new Date(wide.run_at as Date).toISOString(),
        }) as unknown,
      })
    )
  })

  it("goes on past one approver it cannot read: that action skipped, the next run (review D1)", async () => {
    const { container } = containerOf({
      run: [
        { id: "aiact_1", user_id: "user_unread" },
        { id: "aiact_3", user_id: "user_1" },
      ],
    })

    const result = await runDueActions(container, now)

    expect(result.skipped).toEqual(["aiact_1"])
    expect(result.ran).toEqual(["aiact_3"])
  })
})

describe("planned work cut short (review O3)", () => {
  const stuckRun = rowOf({
    id: "aiact_stuck",
    status: "confirmed",
    run_at: new Date(now.getTime() - 60 * MINUTE),
    revert_at: new Date(now.getTime() + 60 * MINUTE),
    updated_at: new Date(now.getTime() - 60 * MINUTE),
  })

  it("is closed as failed, its approver and the team told", async () => {
    const { container, store, notifications } = containerOf({ stuck: [stuckRun] })

    const result = await runDueActions(container, now)

    expect(result.interrupted).toEqual(["aiact_stuck"])
    expect(store.failStuck).toHaveBeenCalledWith(
      "user_1",
      "aiact_stuck",
      expect.objectContaining({ cutoff: expect.any(Date) as unknown }) as unknown
    )
    const sent = (
      notifications.createNotifications.mock.calls as unknown as [
        { trigger_type: string; receiver_id?: string | null },
      ][]
    ).map(([each]) => [each.trigger_type, each.receiver_id ?? null])
    expect(sent).toEqual([
      ["ai.action_interrupted", "user_1"],
      ["ai.action_team_interrupted", null],
    ])
  })

  it("a return cut short is told as a return not made: no later return mends it (review Y2)", async () => {
    const stuckReturn = rowOf({
      id: "aiact_stuck",
      status: "undoing",
      revert_at: new Date(now.getTime() - 60 * MINUTE),
      updated_at: new Date(now.getTime() - 60 * MINUTE),
    })
    const { container, notifications } = containerOf({ stuck: [stuckReturn] })

    await runDueActions(container, now)

    const sent = (
      notifications.createNotifications.mock.calls as unknown as [
        { trigger_type: string; receiver_id?: string | null },
      ][]
    ).map(([each]) => [each.trigger_type, each.receiver_id ?? null])
    expect(sent).toEqual([
      ["ai.action_revert_failed", "user_1"],
      ["ai.action_team_revert_failed", null],
    ])
  })

  it("tells only the team when its approver left", async () => {
    const { container, notifications } = containerOf({ stuck: [stuckRun], users: [] })

    await runDueActions(container, now)

    expect(notifications.createNotifications).toHaveBeenCalledTimes(1)
    expect(notifications.createNotifications).toHaveBeenCalledWith(
      expect.objectContaining({ trigger_type: "ai.action_team_interrupted" })
    )
  })
})

describe("the approver's role at run time", () => {
  it("is none for a user removed or a support session; their role otherwise", async () => {
    const { container } = containerOf({ users: ["user_1"] })

    expect(await approverRole(container, "user_1")).toBe("admin")
    expect(await approverRole(container, "user_gone")).toBeNull()
    expect(await approverRole(container, `${SUPPORT_ACTOR_PREFIX}01JTEST`)).toBeNull()
  })
})
