import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { STAFF_PUSH_MODULE } from "../../modules/staff-push"
import type StaffPushModuleService from "../../modules/staff-push/service"
import { groupsOf } from "../../modules/staff-push/service"
import type {
  FcmRegisterInput,
  StaffPushDeviceRow,
  WebRegisterInput,
} from "../../modules/staff-push/service"
import { recordAuditEntryStep } from "../audit-log/steps/record-audit-entry"

type Container = Pick<MedusaContainer, "resolve">

/** A member's devices at most; registering one more drops the one seen longest ago. */
export const MAX_DEVICES_PER_MEMBER = 10

/** A device as its owner's settings show it: never the subscription. */
export interface PushDeviceView {
  id: string
  kind: "web" | "fcm"
  label: string
  groups: string[]
  last_seen_at: string
  created_at: string | null
}

const iso = (value: Date | string | undefined): string | null =>
  value === undefined ? null : new Date(value).toISOString()

export const deviceView = (row: StaffPushDeviceRow): PushDeviceView => ({
  id: row.id,
  kind: row.kind,
  label: row.label,
  groups: groupsOf(row),
  last_seen_at: iso(row.last_seen_at) ?? "",
  created_at: iso(row.created_at),
})

const VIEW_FIELDS = ["id", "user_id", "kind", "label", "groups", "last_seen_at", "created_at"]

/** The member's own devices, the last seen first. */
export async function myPushDevices(
  container: Container,
  userId: string
): Promise<PushDeviceView[]> {
  const rows = (await container
    .resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
    .listStaffPushDevices(
      { user_id: userId },
      { select: VIEW_FIELDS, order: { last_seen_at: "DESC" }, take: MAX_DEVICES_PER_MEMBER * 2 }
    )) as StaffPushDeviceRow[]
  return rows.map(deviceView)
}

/** The member's own device, or not found: another's reads as none (never a 403 that tells). */
export async function ownDevice(
  service: StaffPushModuleService,
  userId: string,
  id: string
): Promise<StaffPushDeviceRow> {
  const [row] = (await service.listStaffPushDevices(
    { id, user_id: userId },
    { take: 1 }
  )) as StaffPushDeviceRow[]
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "staff_push.unknown")
  }
  return row
}

const recreate = (row: StaffPushDeviceRow) => ({
  id: row.id,
  user_id: row.user_id,
  kind: row.kind,
  endpoint_hash: row.endpoint_hash,
  sealed: row.sealed,
  label: row.label,
  groups: row.groups as Record<string, unknown>,
  last_seen_at: new Date(row.last_seen_at),
  registered_at: new Date(row.registered_at),
  failure_count: row.failure_count,
})

/**
 * A browser's subscription or an app's FCM token (adr/0094 §9), for the
 * member. `old_endpoint`: the subscription a browser's renews (the service
 * worker's `pushsubscriptionchange`); an app's token has no renewal.
 */
export type RegisterInput =
  | (WebRegisterInput & { old_endpoint?: string | undefined })
  | (FcmRegisterInput & { old_endpoint?: undefined })

/** The saved device, and the member it was taken from (another's row registered again), if any. */
interface RegisterOutput {
  device: PushDeviceView
  taken_from: string | null
}

interface RegisterUndo {
  id: string
  before: StaffPushDeviceRow | null
  dropped: StaffPushDeviceRow | null
}

/**
 * The browser's subscription or the app's token saved for the member (taken over if another
 * had it), then the member's oldest devices past `MAX_DEVICES_PER_MEMBER`
 * dropped. A renewal (`old_endpoint`) is saved only in the place of the
 * member's own device (security review, PR #734; lib/staff-push/renewal.ts):
 * anything else reads as not found, as another's device does. Undone: the
 * rows as they were, or none. A device dropped for room is not brought
 * back: it was the one least used, and registers again.
 */
const registerDeviceStep = createStep(
  "staff-push-register",
  async (input: RegisterInput, { container }) => {
    const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
    // A renewal is a browser subscription's only (an app's token has none)
    const saved =
      input.subscription && input.old_endpoint !== undefined
        ? await service.renew(input, input.old_endpoint)
        : await service.register(input)
    if (!saved) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "staff_push.renew_unknown")
    }
    const { device, before, dropped } = saved
    const mine = (await service.listStaffPushDevices(
      { user_id: input.user_id },
      { select: ["id"], order: { last_seen_at: "DESC" }, take: MAX_DEVICES_PER_MEMBER * 2 }
    )) as { id: string }[]
    const extra = mine.slice(MAX_DEVICES_PER_MEMBER).map((row) => row.id)
    if (extra.length > 0) {
      await service.deleteStaffPushDevices(extra.filter((id) => id !== device.id))
    }
    const undo: RegisterUndo = { id: device.id, before, dropped }
    const taken_from = before && before.user_id !== input.user_id ? before.user_id : null
    const output: RegisterOutput = { device: deviceView(device), taken_from }
    return new StepResponse(output, undo)
  },
  async (undo: RegisterUndo | undefined, { container }) => {
    if (!undo) {
      return
    }
    const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
    if (undo.before) {
      const { id, ...values } = recreate(undo.before)
      await service.updateStaffPushDevices({ id, ...values })
    } else {
      await service.deleteStaffPushDevices([undo.id])
    }
    if (undo.dropped) {
      await service.createStaffPushDevices(recreate(undo.dropped))
    }
  }
)

/**
 * A device saved for the member. Taken from another member (the same
 * browser or phone, another sign-in): written to the audit log with both
 * members' ids only, never the subscription or token (security review L2,
 * PR #738).
 */
export const registerPushDeviceWorkflow = createWorkflow(
  { name: "staff-push-register", store: false },
  (input: WorkflowData<RegisterInput>) => {
    const saved = registerDeviceStep(input)
    when("staff-push-device-taken-over", { saved }, ({ saved }) => saved.taken_from !== null).then(
      () => {
        recordAuditEntryStep(
          transform({ input, saved }, ({ input, saved }) => ({
            kind: "mutation" as const,
            action: "staff_push.device_taken_over",
            actor_type: "user",
            actor_id: input.user_id,
            resource_type: "staff_push_device",
            resource_id: saved.device.id,
            outcome: 200,
            changes: {
              device_kind: saved.device.kind,
              from_user_id: saved.taken_from,
              to_user_id: input.user_id,
            },
          }))
        )
      }
    )
    return new WorkflowResponse(transform({ saved }, ({ saved }) => saved.device))
  }
)

interface GroupsInput {
  user_id: string
  id: string
  groups: string[]
}

/** The member's own device's groups; undone to what they were. */
const setGroupsStep = createStep(
  "staff-push-set-groups",
  async (input: GroupsInput, { container }) => {
    const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
    const row = await ownDevice(service, input.user_id, input.id)
    const updated = (await service.updateStaffPushDevices({
      id: row.id,
      groups: input.groups as unknown as Record<string, unknown>,
    })) as unknown as StaffPushDeviceRow
    return new StepResponse(deviceView(updated), { id: row.id, groups: groupsOf(row) })
  },
  async (undo: { id: string; groups: string[] } | undefined, { container }) => {
    if (undo) {
      await container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE).updateStaffPushDevices({
        id: undo.id,
        groups: undo.groups as unknown as Record<string, unknown>,
      })
    }
  }
)

export const setPushDeviceGroupsWorkflow = createWorkflow(
  { name: "staff-push-set-groups", store: false },
  (input: WorkflowData<GroupsInput>) => new WorkflowResponse(setGroupsStep(input))
)

/** The member's own device removed (signed out there, or from their settings); undone, it is back. */
const removeDeviceStep = createStep(
  "staff-push-remove",
  async (input: { user_id: string; id: string }, { container }) => {
    const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
    const row = await ownDevice(service, input.user_id, input.id)
    await service.deleteStaffPushDevices([row.id])
    return new StepResponse(row.id, row)
  },
  async (row: StaffPushDeviceRow | undefined, { container }) => {
    if (row) {
      await container
        .resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
        .createStaffPushDevices(recreate(row))
    }
  }
)

export const removePushDeviceWorkflow = createWorkflow(
  { name: "staff-push-remove", store: false },
  (input: WorkflowData<{ user_id: string; id: string }>) =>
    new WorkflowResponse(removeDeviceStep(input))
)
