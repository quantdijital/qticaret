import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { visibleGroups } from "../../../../../lib/cp-push/groups"
import { endpointHashOf, sealSubscription } from "../../../../../lib/cp-push/seal"
import { vapidOf } from "../../../../../lib/cp-push/vapid"
import { myPushDevices, registerPushDeviceWorkflow } from "../../../../../workflows/cp-push/devices"
import { checkRenewal } from "../../../../../workflows/cp-push/renewal"
import { cpStaff } from "../../../../http/caller"
import type { PostCpPushDeviceType } from "./validators"

/**
 * GET /admin/cp/me/push-devices (every member, about themselves; adr/0094
 * Ek 2026-12-11): one's own devices, whether push works on this server
 * (its VAPID public key for the browser) and the groups one's role sees.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const userId = req.auth_context.actor_id
  const role = await cpStaff(req).roleOf(userId)
  const vapid = vapidOf()
  res.setHeader("Cache-Control", "no-store")
  res.json({
    enabled: vapid !== null,
    public_key: vapid?.publicKey ?? null,
    groups: visibleGroups(role),
    devices: await myPushDevices(req.scope, userId),
  })
}

/**
 * POST /admin/cp/me/push-devices: this browser's subscription saved for the
 * caller (registered again, it is renewed; their groups kept). A new
 * device gets every group the role sees. With `old_endpoint` (the service
 * worker's renewal) only for the caller's own device. Refused while push
 * is off here. The subscription is sealed before any workflow sees it.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostCpPushDeviceType>,
  res: MedusaResponse
): Promise<void> {
  const userId = req.auth_context.actor_id
  if (!vapidOf()) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "cp.push_disabled")
  }
  const { subscription, label, groups, old_endpoint } = req.validatedBody
  const replacesId =
    old_endpoint === undefined
      ? null
      : await checkRenewal(req.scope, userId, subscription.endpoint, old_endpoint)
  const role = await cpStaff(req).roleOf(userId)
  const allowed = visibleGroups(role)
  // As the device's groups route: only among the groups the role sees
  if (groups?.some((group) => !allowed.includes(group))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.push_groups_invalid")
  }
  const { result } = await registerPushDeviceWorkflow(req.scope).run({
    input: {
      user_id: userId,
      endpoint_hash: endpointHashOf(subscription.endpoint),
      sealed: await sealSubscription(userId, {
        endpoint: subscription.endpoint,
        keys: subscription.keys,
      }),
      label,
      groups,
      default_groups: allowed,
      replaces_id: replacesId,
    },
  })
  res.setHeader("Cache-Control", "no-store")
  res.json({ device: result })
}
