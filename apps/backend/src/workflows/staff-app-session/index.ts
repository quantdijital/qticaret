import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import {
  endAppSessionsStep,
  openAppSessionStep,
  recordAppSessionOpenedStep,
  reopenAppSessionStep,
  rotateAppSessionStep,
} from "./steps"
import type { EndSessionsInput, OpenSessionInput, RequestFacts, RotateInput } from "./steps"

export { APP_SESSION_RESOURCE } from "./steps"
export type { EndSessionsInput, OpenSessionInput, RequestFacts, RotateInput } from "./steps"

/**
 * A staff app session opens after a sign-in (adr/0094 Ek 2026-12-11 §3):
 * the row, then its audit entry. Input and output hold the refresh
 * token's keyed hash only, never the token.
 */
export const openStaffAppSessionWorkflow = createWorkflow(
  "staff-app-session-open",
  (input: WorkflowData<{ session: OpenSessionInput; facts: RequestFacts | null }>) => {
    const id = openAppSessionStep(input.session)
    recordAppSessionOpenedStep(input)
    return new WorkflowResponse(id)
  }
)

/** One refresh: rotated, a reuse that ended the session, or invalid. */
export const refreshStaffAppSessionWorkflow = createWorkflow(
  "staff-app-session-refresh",
  (input: WorkflowData<RotateInput>) => new WorkflowResponse(rotateAppSessionStep(input))
)

/** Ends a member's app sessions: a sign-out, a password change, "end others", leaving the team. */
export const endStaffAppSessionsWorkflow = createWorkflow(
  "staff-app-session-end",
  (input: WorkflowData<EndSessionsInput>) => new WorkflowResponse(endAppSessionsStep(input))
)

/** The member's own app session after a password change made from it: kept (`opened_at` now). */
export const reopenStaffAppSessionWorkflow = createWorkflow(
  "staff-app-session-reopen",
  (input: WorkflowData<{ id: string; user_id: string }>) =>
    new WorkflowResponse(reopenAppSessionStep(input))
)
