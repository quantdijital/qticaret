import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { removeUserAccountWorkflow } from "@medusajs/medusa/core-flows"
import type { StaffRole } from "../../lib/staff"
import { AI_MODULE } from "../../modules/ai"
import type AiModuleService from "../../modules/ai/service"
import { AI_CHAT_MODULE } from "../../modules/ai-chat"
import type AiChatModuleService from "../../modules/ai-chat/service"
import { MESSAGING_MODULE } from "../../modules/messaging"
import type MessagingModuleService from "../../modules/messaging/service"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"
import { afterStaffLeft } from "../ai/chat-actions/staff-left"
import { endAppSessionsStep } from "../staff-app-session/steps"
import { forgetStaffPushDevices } from "../staff-push/retention"

interface Previous {
  user_id: string
  role: StaffRole
  assigned_by: string | null
}

/** The member's role taken first (the last owner keeps theirs); undone, it comes back. */
const takeRoleStep = createStep(
  "staff-take-role",
  async (userId: string, { container }) => {
    const roles = container.resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
    const [row] = await roles.listStaffRoles(
      { user_id: userId },
      { select: ["role", "assigned_by"], take: 1 }
    )
    await roles.removeRole(userId)
    return new StepResponse<void, Previous | null>(
      undefined,
      row ? { user_id: userId, role: row.role, assigned_by: row.assigned_by } : null
    )
  },
  async (previous: Previous | null | undefined, { container }) => {
    if (previous) {
      await container
        .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
        .setRole(previous.user_id, previous.role, previous.assigned_by)
    }
  }
)

/**
 * What the AI core keeps of the member (docs/kvkk-envanter.md §4): their
 * remembered services go, their id leaves the usage rows. The last step,
 * so nothing after it can fail and ask for it back: no compensation (a
 * deleted choice is only a convenience, and the login it served is gone).
 */
const forgetAiStaffStep = createStep("staff-forget-ai", async (userId: string, { container }) => {
  await container.resolve<AiModuleService>(AI_MODULE).forgetStaff(userId)
  // adr/0093 §5: their chat conversations go with them
  const { cancelled } = await container
    .resolve<AiChatModuleService>(AI_CHAT_MODULE)
    .forgetStaff(userId)
  // Their plans not yet run were cancelled: the team is told; their own alerts go (PR #697 C1, D6)
  await afterStaffLeft(container, userId, cancelled)
  // Their own word on the summary e-mail and the periods it went for
  await container.resolve<MessagingModuleService>(MESSAGING_MODULE).forgetSummaryPref(userId)
  return new StepResponse(undefined)
})

/**
 * The member's push devices (adr/0094 §4): their phones stop getting the
 * shop's alerts. Last, as the AI step: no compensation (a subscription is a
 * convenience; the login it served is gone, and the browser registers anew).
 */
const forgetPushDevicesStep = createStep(
  "staff-forget-push-devices",
  async (userId: string, { container }) => {
    await forgetStaffPushDevices(container, userId)
    return new StepResponse(undefined)
  }
)

/**
 * A member leaves the staff (F12.6, adr/0040 §4): their app sessions, their role, then their
 * user and login, then what the AI core kept of them and their push devices. Their open session reaches nothing from the next request
 * on: a user without a role is refused.
 */
export const removeStaffMemberWorkflow = createWorkflow(
  "staff-remove-member",
  (input: WorkflowData<{ user_id: string }>) => {
    // adr/0094 Ek 2026-12-11: their staff app sessions end first, never given back (a later
    // failure only costs a new sign-in; ending them last would leave the AI step un-last)
    endAppSessionsStep(
      transform({ input }, ({ input: given }) => ({
        user_id: given.user_id,
        reason: "staff_removed" as const,
        facts: null,
      }))
    )
    takeRoleStep(input.user_id)
    removeUserAccountWorkflow.runAsStep({ input: { userId: input.user_id } })
    forgetAiStaffStep(input.user_id)
    forgetPushDevicesStep(input.user_id)
    return new WorkflowResponse(input.user_id)
  }
)
