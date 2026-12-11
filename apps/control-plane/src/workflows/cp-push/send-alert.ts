import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { CP_ALERT_KINDS, pushPayloadOf } from "../../lib/cp-push/payload"
import type { CpStaffAlert, ShopLabel } from "../../lib/cp-push/payload"
import { devicesFor } from "../../lib/cp-push/recipients"
import { vapidOf } from "../../lib/cp-push/vapid"
import { CP_STAFF_MODULE } from "../../modules/cp-staff"
import type CpStaffModuleService from "../../modules/cp-staff/service"
import { groupsOf } from "../../modules/cp-push/service"
import type { CpPushDeviceRow } from "../../modules/cp-push/service"
import { cpPushIn, tenantsIn } from "../modules"
import { recordPushOutcomesStep, sendPushesStep } from "./steps"
import type { PushSend } from "./steps"

type Container = Pick<MedusaContainer, "resolve">

// Every device of the platform's staff: a handful of people, a few each
const MAX_DEVICES = 500

/** The shop as a push names it (name and Mağaza No); null when it cannot be read. */
async function shopLabelOf(container: Container, tenantId: string): Promise<ShopLabel | null> {
  try {
    const [row] = (await tenantsIn(container).listTenants(
      { id: tenantId },
      { select: ["name", "shop_no"], take: 1 }
    )) as unknown as ShopLabel[]
    return row ?? null
  } catch {
    return null
  }
}

/**
 * Which device gets the alert's push: every granted, active member whose
 * role reads its group's page, on the devices with that group on
 * (lib/cp-push/recipients.ts). Reads only; nothing while this server has
 * no VAPID keys.
 */
export async function planAlertPush(
  container: Container,
  alert: CpStaffAlert
): Promise<PushSend[]> {
  if (!vapidOf()) {
    return []
  }
  const devices = (await cpPushIn(container).listCpPushDevices(
    {},
    { select: ["id", "user_id", "groups"], take: MAX_DEVICES }
  )) as Pick<CpPushDeviceRow, "id" | "user_id" | "groups">[]
  if (devices.length === 0) {
    return []
  }
  const members = await container
    .resolve<CpStaffModuleService>(CP_STAFF_MODULE)
    .membersOf([...new Set(devices.map((device) => device.user_id))])
  const targets = devicesFor(
    CP_ALERT_KINDS[alert.kind],
    devices.map((device) => ({ ...device, groups: groupsOf(device) })),
    members
  )
  if (targets.length === 0) {
    return []
  }
  const payload = pushPayloadOf(alert, await shopLabelOf(container, alert.tenant_id))
  return targets.map((device) => ({ device_id: device.id, payload }))
}

const planAlertPushStep = createStep(
  "cp-push-plan",
  async (alert: CpStaffAlert, { container }) =>
    new StepResponse(await planAlertPush(container, alert))
)

/**
 * One staff alert sent by push to the devices that may get it (adr/0094
 * Ek 2026-12-11). The plan reads; the sends cannot be called back (no
 * compensation); only the devices' state is written, and undone on a
 * failure after it.
 */
export const sendAlertPushWorkflow = createWorkflow(
  { name: "cp-push-alert", store: false },
  (input: WorkflowData<CpStaffAlert>) => {
    const sends = planAlertPushStep(input)
    const results = sendPushesStep(sends)
    const dropped = recordPushOutcomesStep(results)
    return new WorkflowResponse(dropped)
  }
)
