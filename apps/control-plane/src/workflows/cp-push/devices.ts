import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type CpPushModuleService from "../../modules/cp-push/service"
import { groupsOf, groupsValue } from "../../modules/cp-push/service"
import type { CpPushDeviceRow, RegisterDeviceInput } from "../../modules/cp-push/service"
import { cpPushIn } from "../modules"
import { undoableStep } from "../undoable"

/**
 * One's own push devices (adr/0094 Ek 2026-12-11; the shop's
 * workflows/staff-push/devices.ts): registered, their groups set, removed.
 * The subscription comes in sealed (lib/cp-push/seal.ts): no workflow
 * input holds a device's address in the clear (adr/0061 §4.3).
 */

type Container = Pick<MedusaContainer, "resolve">

/** A member's devices at most; registering one more drops the one seen longest ago. */
export const MAX_DEVICES_PER_MEMBER = 10

/** A device as its owner's account page shows it: never the subscription. */
export interface PushDeviceView {
  id: string
  label: string
  groups: string[]
  last_seen_at: string
  created_at: string | null
}

const iso = (value: Date | string | undefined): string | null =>
  value === undefined ? null : new Date(value).toISOString()

export const deviceView = (row: CpPushDeviceRow): PushDeviceView => ({
  id: row.id,
  label: row.label,
  groups: groupsOf(row),
  last_seen_at: iso(row.last_seen_at) ?? "",
  created_at: iso(row.created_at),
})

const VIEW_FIELDS = ["id", "user_id", "label", "groups", "last_seen_at", "created_at"]

/** The member's own devices, the last seen first. */
export async function myPushDevices(
  container: Container,
  userId: string
): Promise<PushDeviceView[]> {
  const rows = (await cpPushIn(container).listCpPushDevices(
    { user_id: userId },
    { select: VIEW_FIELDS, order: { last_seen_at: "DESC" }, take: MAX_DEVICES_PER_MEMBER * 2 }
  )) as CpPushDeviceRow[]
  return rows.map(deviceView)
}

/** The member's own device, or not found: another's reads as none (never a 403 that tells). */
export async function ownDevice(
  service: CpPushModuleService,
  userId: string,
  id: string
): Promise<CpPushDeviceRow> {
  const [row] = (await service.listCpPushDevices(
    { id, user_id: userId },
    { take: 1 }
  )) as CpPushDeviceRow[]
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "cp.push_device_unknown")
  }
  return row
}

export const recreate = (row: CpPushDeviceRow) => ({
  id: row.id,
  user_id: row.user_id,
  endpoint_hash: row.endpoint_hash,
  sealed: row.sealed,
  label: row.label,
  groups: row.groups as Record<string, unknown>,
  last_seen_at: new Date(row.last_seen_at),
  registered_at: new Date(row.registered_at),
  failure_count: row.failure_count,
})

export interface RegisterInput extends RegisterDeviceInput {
  /**
   * A renewal by the service worker (`pushsubscriptionchange`): the row of
   * the subscription it replaces, removed once the new one is saved (its
   * groups carried over). Checked as the caller's by the route.
   */
  replaces_id?: string | null
}

interface RegisterUndo {
  id: string
  before: CpPushDeviceRow | null
  replaced: CpPushDeviceRow | null
}

/**
 * The browser's subscription saved for the member (taken over if another
 * had it), the row it replaces removed, then the member's oldest devices
 * past `MAX_DEVICES_PER_MEMBER` dropped. Undone: the rows as they were. A
 * device dropped for room is not brought back: it was the one least used,
 * and registers again.
 */
const registerDeviceStep = undoableStep(
  "cp-push-register",
  async (input: RegisterInput, container) => {
    const service = cpPushIn(container)
    const replaced = input.replaces_id
      ? await ownDevice(service, input.user_id, input.replaces_id)
      : null
    const register: RegisterDeviceInput = {
      user_id: input.user_id,
      endpoint_hash: input.endpoint_hash,
      sealed: input.sealed,
      label: input.label,
      groups: input.groups,
      default_groups: input.default_groups,
    }
    const { device, before } = await service.register({
      ...register,
      groups: register.groups ?? (replaced ? groupsOf(replaced) : undefined),
    })
    if (replaced && replaced.id !== device.id) {
      await service.deleteCpPushDevices([replaced.id])
    }
    const mine = (await service.listCpPushDevices(
      { user_id: input.user_id },
      { select: ["id"], order: { last_seen_at: "DESC" }, take: MAX_DEVICES_PER_MEMBER * 2 }
    )) as { id: string }[]
    const extra = mine
      .slice(MAX_DEVICES_PER_MEMBER)
      .map((row) => row.id)
      .filter((id) => id !== device.id)
    if (extra.length > 0) {
      await service.deleteCpPushDevices(extra)
    }
    const undo: RegisterUndo = {
      id: device.id,
      before,
      replaced: replaced && replaced.id !== device.id ? replaced : null,
    }
    return { output: deviceView(device), undo }
  },
  async (undo: RegisterUndo, container) => {
    const service = cpPushIn(container)
    if (undo.before) {
      const { id, ...values } = recreate(undo.before)
      await service.updateCpPushDevices({ id, ...values })
    } else {
      await service.deleteCpPushDevices([undo.id])
    }
    if (undo.replaced) {
      await service.createCpPushDevices(recreate(undo.replaced))
    }
  }
)

export const registerPushDeviceWorkflow = createWorkflow(
  { name: "cp-push-register", store: false },
  (input: WorkflowData<RegisterInput>) => new WorkflowResponse(registerDeviceStep(input))
)

interface GroupsInput {
  user_id: string
  id: string
  groups: string[]
}

/** The member's own device's groups; undone to what they were. */
const setGroupsStep = undoableStep(
  "cp-push-set-groups",
  async (input: GroupsInput, container) => {
    const service = cpPushIn(container)
    const row = await ownDevice(service, input.user_id, input.id)
    const updated = (await service.updateCpPushDevices({
      id: row.id,
      groups: groupsValue(input.groups),
    })) as unknown as CpPushDeviceRow
    return { output: deviceView(updated), undo: { id: row.id, groups: groupsOf(row) } }
  },
  async (undo: { id: string; groups: string[] }, container) => {
    await cpPushIn(container).updateCpPushDevices({ id: undo.id, groups: groupsValue(undo.groups) })
  }
)

export const setPushDeviceGroupsWorkflow = createWorkflow(
  { name: "cp-push-set-groups", store: false },
  (input: WorkflowData<GroupsInput>) => new WorkflowResponse(setGroupsStep(input))
)

/** The member's own device removed (signed out there, or from their account); undone, it is back. */
const removeDeviceStep = undoableStep(
  "cp-push-remove",
  async (input: { user_id: string; id: string }, container) => {
    const service = cpPushIn(container)
    const row = await ownDevice(service, input.user_id, input.id)
    await service.deleteCpPushDevices([row.id])
    return { output: row.id, undo: row }
  },
  async (row: CpPushDeviceRow, container) => {
    await cpPushIn(container).createCpPushDevices(recreate(row))
  }
)

export const removePushDeviceWorkflow = createWorkflow(
  { name: "cp-push-remove", store: false },
  (input: WorkflowData<{ user_id: string; id: string }>) =>
    new WorkflowResponse(removeDeviceStep(input))
)
