import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ValidationError } from "../../../../../lib/errors"
import { visibleGroups } from "../../../../../lib/staff-push/recipients"
import { vapidOf } from "../../../../../lib/staff-push/vapid"
import {
  myPushDevices,
  registerPushDeviceWorkflow,
} from "../../../../../workflows/staff-push/devices"
import { staffRoleOf } from "../../../../http/staff-guard"
import type { AdminPostMyPushDeviceType } from "./validators"

async function roleOf(req: AuthenticatedMedusaRequest) {
  const role = await staffRoleOf(req)
  if (!role) {
    throw new ValidationError("staff.no_role")
  }
  return role
}

/**
 * GET /admin/staff/me/push-devices: the signed-in member's own devices,
 * whether push works on this server (its VAPID key for the browser), and
 * the alert groups their role sees. Any role, about themselves.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const role = await roleOf(req)
  const vapid = vapidOf()
  res.json({
    enabled: vapid !== null,
    public_key: vapid?.publicKey ?? null,
    groups: visibleGroups(role),
    devices: await myPushDevices(req.scope, req.auth_context.actor_id),
  })
}

/**
 * POST /admin/staff/me/push-devices: this browser's subscription saved for
 * the caller (registered again, it is renewed; their groups kept). A new
 * device gets every group the role sees. Refused while push is off here.
 * With `old_endpoint` (the service worker renewing a subscription) it
 * replaces that device only when it is the caller's; anything else reads
 * as not found.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminPostMyPushDeviceType>,
  res: MedusaResponse
): Promise<void> {
  const role = await roleOf(req)
  if (!vapidOf()) {
    throw new ValidationError("staff_push.disabled")
  }
  const { subscription, old_endpoint, label, groups } = req.validatedBody
  const { result } = await registerPushDeviceWorkflow(req.scope).run({
    input: {
      user_id: req.auth_context.actor_id,
      subscription: { endpoint: subscription.endpoint, keys: subscription.keys },
      old_endpoint,
      label,
      groups,
      default_groups: visibleGroups(role),
    },
  })
  res.json({ device: result })
}
