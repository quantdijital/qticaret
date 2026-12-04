import { asValue } from "@medusajs/framework/awilix"
import { Modules, createMedusaContainer } from "@medusajs/framework/utils"
import type { ActionRow } from "../../../../lib/ai/chat/actions/block"
import type { ActionStatus } from "../../../../lib/ai/chat/actions/types"
import type { StaffRole } from "../../../../lib/staff/permissions"
import { AI_CHAT_MODULE } from "../../../../modules/ai-chat"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import { CONTROL_PLANE_MODULE } from "../../../../modules/control-plane"
import { PLATFORM_SETTINGS_MODULE } from "../../../../modules/platform-settings"
import type { ActionOp } from "../steps"
import { chatActionWorkflow } from "../workflow"

/**
 * The action workflow specs' fakes: a stored row, the store's statements
 * as they behave (owner-matched, conditional on the state) and a click run
 * through the real workflow. The kind itself is mocked in each spec.
 */

export const MINUTE = 60_000
export const ACTION_ID = "aiact_01JTESTACTION0000000000001"

export function rowOf(fields: Partial<ActionRow> = {}): ActionRow {
  return {
    id: ACTION_ID,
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
    run_at: null,
    revert_at: null,
    ran_at: null,
    reminded_at: null,
    approved_at: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...fields,
  }
}

interface Move {
  from: ActionStatus | readonly ActionStatus[]
  to: ActionStatus
  now: Date
  unexpired?: boolean
  undoOpen?: boolean
  approve?: boolean
}

const due = (at: Date | string | null, now: Date) =>
  at !== null && new Date(at).getTime() <= now.getTime()

export function fakeStore(rows: ActionRow[]) {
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
      const from: readonly ActionStatus[] = typeof move.from === "string" ? [move.from] : move.from
      const open =
        row !== undefined &&
        from.includes(row.status) &&
        (move.unexpired !== true || new Date(row.expires_at).getTime() > move.now.getTime()) &&
        (move.undoOpen !== true ||
          (row.undo_until !== null && new Date(row.undo_until).getTime() > move.now.getTime()))
      if (row === undefined || !open) {
        return Promise.resolve(null)
      }
      row.status = move.to
      row.updated_at = move.now
      if (move.approve === true) {
        row.approved_at = move.now
      }
      return Promise.resolve({ ...row })
    }),
    // Ek "Planlı eylemler": by id alone (the job, a manager's cancel), the job's claim, a return off
    actionById: jest.fn((id: string) => {
      const row = byId.get(id)
      return Promise.resolve(row === undefined ? null : { ...row })
    }),
    claimDue: jest.fn((id: string, kind: "run" | "revert", now: Date) => {
      const row = byId.get(id)
      const open =
        row !== undefined &&
        (kind === "run"
          ? row.status === "scheduled" && due(row.run_at, now)
          : (row.status === "done" || row.status === "failed") && due(row.revert_at, now))
      if (row === undefined || !open) {
        return Promise.resolve(null)
      }
      row.status = kind === "run" ? "confirmed" : "undoing"
      row.updated_at = now
      return Promise.resolve({ ...row })
    }),
    dropRevert: jest.fn((id: string, userId: string | null, now: Date) => {
      const row = byId.get(id)
      if (
        row === undefined ||
        !(row.status === "done" || row.status === "failed") ||
        row.revert_at === null ||
        (userId !== null && row.user_id !== userId)
      ) {
        return Promise.resolve(null)
      }
      row.revert_at = null
      const until = row.ran_at === null ? 0 : new Date(row.ran_at).getTime() + 15 * MINUTE
      row.undo_until = until > now.getTime() ? new Date(until) : null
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
          ran_at?: Date
          revert_at?: null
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
        row.ran_at = settle.ran_at ?? row.ran_at
        row.revert_at = settle.revert_at === undefined ? row.revert_at : null
        return Promise.resolve({ ...row })
      }
    ),
    saveProgress: jest.fn((id: string, undo: Record<string, unknown>) => {
      const row = byId.get(id)
      if (row?.status === "confirmed") {
        row.result = { undo }
        row.updated_at = new Date()
      }
      return Promise.resolve()
    }),
    touchAction: jest.fn(() => Promise.resolve()),
    failStuck: jest.fn(
      (userId: string, id: string, stuck: { cutoff: Date; undo_until: Date | null }) => {
        const row = own(userId, id)
        if (
          row === undefined ||
          !(row.status === "confirmed" || row.status === "undoing") ||
          new Date(row.updated_at).getTime() > stuck.cutoff.getTime()
        ) {
          return Promise.resolve(null)
        }
        // As the statement: a run cut short keeps its planned return, a return cut short ends
        row.undo_until =
          row.status === "confirmed" && row.revert_at !== null ? null : stuck.undo_until
        row.revert_at = row.status === "undoing" ? null : row.revert_at
        row.status = "failed"
        row.error_code = "ai.action_interrupted"
        return Promise.resolve({ ...row })
      }
    ),
    appendReply: jest.fn(() => Promise.resolve({ id: "aimsg_2", created_at: new Date() })),
  }
}

export const audit = { record: jest.fn(() => Promise.resolve(undefined)) }

/** The bell's writes (a planned action's outcome to its approver). */
export const notifications = { createNotifications: jest.fn(() => Promise.resolve([])) }

/** The platform settings a planned run reads: the assistant feature. */
export function platformSettings(on: boolean) {
  return { isFeatureEnabled: jest.fn(() => Promise.resolve(on)) }
}

/** The control plane a run asks the shop's status of: unmanaged (open) when null. */
export function controlPlane(status: "active" | "restricted" | "suspended" | null) {
  return {
    planState: jest.fn(() =>
      Promise.resolve(status === null ? { managed: false } : { managed: true, status })
    ),
  }
}

export function run(
  store: ReturnType<typeof fakeStore>,
  op: ActionOp,
  who: {
    user_id?: string
    role?: StaffRole | null
    by?: "person" | "scheduler"
    manager?: boolean
    /** The shop's assistant on (the default) or off at run time. */
    feature?: boolean
    /** The action's approver was removed from the team. */
    approverLeft?: boolean
    /** The shop's plan status at run time (unmanaged, open, by default). */
    plan?: "active" | "restricted" | "suspended" | null
    /** The person answered the card's second question. */
    confirm_twice?: boolean
  } = {}
) {
  const container = createMedusaContainer()
  container.register(
    Modules.USER,
    asValue({
      listUsers: jest.fn((filter: { id: string }) =>
        Promise.resolve(who.approverLeft === true ? [] : [{ id: filter.id }])
      ),
    })
  )
  container.register(AI_CHAT_MODULE, asValue(store))
  container.register(AUDIT_LOG_MODULE, asValue(audit))
  container.register(Modules.NOTIFICATION, asValue(notifications))
  container.register(PLATFORM_SETTINGS_MODULE, asValue(platformSettings(who.feature ?? true)))
  container.register(CONTROL_PLANE_MODULE, asValue(controlPlane(who.plan ?? null)))
  return chatActionWorkflow(container)
    .run({
      input: {
        user_id: who.user_id ?? "user_1",
        role: who.role === undefined ? "owner" : who.role,
        action_id: ACTION_ID,
        op,
        audit: { actor_type: "user", actor_id: who.user_id ?? "user_1" },
        route: `POST /admin/ai/chat/actions/:id/${op}`,
        ...(who.by === undefined ? {} : { by: who.by }),
        ...(who.manager === undefined ? {} : { manager: who.manager }),
        ...(who.confirm_twice === undefined ? {} : { confirm_twice: who.confirm_twice }),
      },
      throwOnError: true,
    })
    .then(
      ({ result }) => ({ result, error: null }),
      (error: unknown) => ({ result: null, error: error as Error })
    )
}
