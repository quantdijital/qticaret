import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { logger } from "../../lib/logging"
import { pushPayloadOf } from "../../lib/staff-push/payload"
import type { FeedRow } from "../../lib/staff-push/payload"
import { devicesFor } from "../../lib/staff-push/recipients"
import { vapidOf } from "../../lib/staff-push/vapid"
import { STAFF_PUSH_MODULE } from "../../modules/staff-push"
import type StaffPushModuleService from "../../modules/staff-push/service"
import { groupsOf } from "../../modules/staff-push/service"
import type { StaffPushDeviceRow } from "../../modules/staff-push/service"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"
import { mfaEnrolledOf } from "./mfa-gate"
import { recordPushOutcomesStep, sendPushesStep } from "./steps"
import type { PushSend } from "./steps"

// The most alerts one event carries to push (a marketplace's report writes a batch)
const MAX_ALERTS = 100
// Every device of the shop's team: a few per member
const MAX_DEVICES = 1000

/** Said once a process: this server has no VAPID keys, so push is off. */
let saidOff = false

/**
 * Which device gets which push: each new bell row to its receiver, or to
 * every member whose role sees it, on the devices with its group on, and
 * only to members who set up 2FA when the shop requires it
 * (lib/staff-push/recipients.ts). Reads only; nothing while this server
 * has no VAPID keys.
 */
export async function planFeedPush(
  container: Pick<MedusaContainer, "resolve">,
  ids: string[]
): Promise<PushSend[]> {
  if (!vapidOf()) {
    if (!saidOff) {
      saidOff = true
      logger.info({ event: "staff_push.off", reason: "vapid_not_set" })
    }
    return []
  }
  const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
  const devices = (await service.listStaffPushDevices(
    {},
    { select: ["id", "user_id", "groups"], take: MAX_DEVICES }
  )) as Pick<StaffPushDeviceRow, "id" | "user_id" | "groups">[]
  if (devices.length === 0 || ids.length === 0) {
    return []
  }
  const notifications = container.resolve(Modules.NOTIFICATION)
  const rows = (await notifications.listNotifications(
    // The row's own id (the generated service takes it); the filter type leaves it out
    { id: ids.slice(0, MAX_ALERTS), channel: "feed" } as Parameters<
      typeof notifications.listNotifications
    >[0],
    { select: ["id", "trigger_type", "receiver_id", "resource_id", "data"], take: MAX_ALERTS }
  )) as (FeedRow & { receiver_id: string | null })[]
  const members = [...new Set(devices.map((device) => device.user_id))]
  const [roles, enrolled] = await Promise.all([
    container.resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE).rolesOf(members),
    mfaEnrolledOf(container, members),
  ])
  const targets = devices.map((device) => ({ ...device, groups: groupsOf(device) }))
  return rows.flatMap((row) => {
    const payload = pushPayloadOf(row)
    return devicesFor(
      { trigger_type: row.trigger_type, receiver_id: row.receiver_id ?? null },
      targets,
      roles,
      enrolled
    ).map((device) => ({ device_id: device.id, payload }))
  })
}

const planFeedPushStep = createStep(
  "staff-push-plan",
  async (ids: string[], { container }) => new StepResponse(await planFeedPush(container, ids))
)

/**
 * A bell write's new alerts sent by push to the team's devices (adr/0094
 * §3). The plan reads; the sends cannot be called back (no compensation);
 * only the devices' state is written, and undone on a failure after it.
 */
export const sendFeedPushWorkflow = createWorkflow(
  { name: "staff-push-feed", store: false },
  (input: WorkflowData<{ ids: string[] }>) => {
    const sends = planFeedPushStep(input.ids)
    const results = sendPushesStep(sends)
    const dropped = recordPushOutcomesStep(results)
    return new WorkflowResponse(dropped)
  }
)
