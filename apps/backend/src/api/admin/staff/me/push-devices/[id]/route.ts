import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  removePushDeviceWorkflow,
  setPushDeviceGroupsWorkflow,
} from "../../../../../../workflows/staff-push/devices"
import type { AdminPatchMyPushDeviceType } from "../validators"

/** PATCH /admin/staff/me/push-devices/:id: which alert groups the caller's own device gets. */
export async function PATCH(
  req: AuthenticatedMedusaRequest<AdminPatchMyPushDeviceType>,
  res: MedusaResponse
): Promise<void> {
  const { result } = await setPushDeviceGroupsWorkflow(req.scope).run({
    input: {
      user_id: req.auth_context.actor_id,
      id: req.params["id"] ?? "",
      groups: req.validatedBody.groups,
    },
  })
  res.json({ device: result })
}

/**
 * DELETE /admin/staff/me/push-devices/:id: the caller's own device removed
 * (from their settings, or as they sign out on it); another's is not found.
 */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { result } = await removePushDeviceWorkflow(req.scope).run({
    input: { user_id: req.auth_context.actor_id, id: req.params["id"] ?? "" },
  })
  res.json({ id: result, object: "staff_push_device", deleted: true })
}
