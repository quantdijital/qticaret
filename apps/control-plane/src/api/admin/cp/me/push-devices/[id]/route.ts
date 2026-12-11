import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { visibleGroups } from "../../../../../../lib/cp-push/groups"
import {
  removePushDeviceWorkflow,
  setPushDeviceGroupsWorkflow,
} from "../../../../../../workflows/cp-push/devices"
import { cpStaff } from "../../../../../http/caller"
import type { PostCpPushDeviceGroupsType } from "../validators"

/**
 * POST /admin/cp/me/push-devices/:id: which groups the caller's own device
 * gets, only among those their role sees; another's device is not found.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<PostCpPushDeviceGroupsType>,
  res: MedusaResponse
): Promise<void> {
  const userId = req.auth_context.actor_id
  const allowed = visibleGroups(await cpStaff(req).roleOf(userId))
  const { groups } = req.validatedBody
  if (groups.some((group) => !allowed.includes(group))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "cp.push_groups_invalid")
  }
  const { result } = await setPushDeviceGroupsWorkflow(req.scope).run({
    input: { user_id: userId, id: req.params["id"] ?? "", groups },
  })
  res.json({ device: result })
}

/**
 * DELETE /admin/cp/me/push-devices/:id: the caller's own device removed
 * (from their account page, or as they sign out on it); another's is not found.
 */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { result } = await removePushDeviceWorkflow(req.scope).run({
    input: { user_id: req.auth_context.actor_id, id: req.params["id"] ?? "" },
  })
  res.json({ id: result, object: "cp_push_device", deleted: true })
}
