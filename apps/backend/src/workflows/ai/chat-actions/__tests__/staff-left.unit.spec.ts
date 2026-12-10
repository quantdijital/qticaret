import { asValue } from "@medusajs/framework/awilix"
import { Modules, createMedusaContainer } from "@medusajs/framework/utils"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import { STAFF_LEFT_ROUTE, afterStaffLeft } from "../staff-left"
import { rowOf } from "./action-fakes"

/**
 * PR #697 review C1, D6: a staff member removed with plans of theirs: each
 * plan cancelled is told to the team and kept in the audit log; their own
 * alerts go with them.
 */

function containerOf(own: { id: string }[], audit = jest.fn(() => Promise.resolve(undefined))) {
  const notifications = {
    createNotifications: jest.fn(() => Promise.resolve([])),
    listNotifications: jest.fn(() => Promise.resolve(own)),
    deleteNotifications: jest.fn(() => Promise.resolve()),
  }
  const container = createMedusaContainer()
  container.register(Modules.NOTIFICATION, asValue(notifications))
  container.register(AUDIT_LOG_MODULE, asValue({ record: audit }))
  return { container, notifications, audit }
}

describe("a staff member removed", () => {
  it("tells the team of each plan cancelled, audits it and deletes their own alerts", async () => {
    const { container, notifications, audit } = containerOf([{ id: "noti_1" }, { id: "noti_2" }])
    const cancelled = rowOf({ id: "aiact_gone", status: "cancelled" })

    await afterStaffLeft(container, "user_1", [cancelled])

    expect(notifications.createNotifications).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger_type: "ai.action_team_cancelled",
        data: expect.objectContaining({
          action_id: "aiact_gone",
          error_code: "ai.action_approver_removed",
        }) as unknown,
      })
    )
    const [sent] = notifications.createNotifications.mock.calls[0] as unknown as [
      { receiver_id?: string | null },
    ]
    expect(sent.receiver_id ?? null).toBeNull()
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: STAFF_LEFT_ROUTE,
        actor_type: "system",
        resource_id: "aiact_gone",
        changes: expect.objectContaining({
          op: "cancel",
          reason: "ai.action_approver_removed",
          approver: "user_1",
        }) as unknown,
      })
    )
    expect(notifications.listNotifications).toHaveBeenCalledWith(
      { receiver_id: "user_1", channel: "feed" },
      expect.anything()
    )
    expect(notifications.deleteNotifications).toHaveBeenCalledWith(["noti_1", "noti_2"])
  })

  it("with no plan and no alert of theirs writes nothing; an audit failure stops nothing", async () => {
    const { container, notifications } = containerOf([])

    await afterStaffLeft(container, "user_1", [])

    expect(notifications.createNotifications).not.toHaveBeenCalled()
    expect(notifications.deleteNotifications).not.toHaveBeenCalled()

    const failing = containerOf(
      [{ id: "noti_1" }],
      jest.fn(() => Promise.reject(new Error("audit down")))
    )
    await afterStaffLeft(failing.container, "user_1", [rowOf({ status: "cancelled" })])
    expect(failing.notifications.deleteNotifications).toHaveBeenCalledWith(["noti_1"])
  })
})
