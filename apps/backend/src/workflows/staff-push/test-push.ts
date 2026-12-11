import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../lib/errors"
import { testPushPayload } from "../../lib/staff-push/payload"
import { fcmAccountOf } from "../../lib/staff-push/fcm-account"
import { vapidOf } from "../../lib/staff-push/vapid"
import { STAFF_PUSH_MODULE } from "../../modules/staff-push"
import type StaffPushModuleService from "../../modules/staff-push/service"
import { ownDevice } from "./devices"
import { recordPushOutcomesStep, sendPushesStep } from "./steps"
import type { PushResult, PushSend } from "./steps"

/** The member's own device, ready for a test push; refused when its kind of push is off on this server. */
const testSendStep = createStep(
  "staff-push-test-plan",
  async (input: { user_id: string; id: string }, { container }) => {
    const service = container.resolve<StaffPushModuleService>(STAFF_PUSH_MODULE)
    const row = await ownDevice(service, input.user_id, input.id)
    if (row.kind === "fcm" ? !fcmAccountOf() : !vapidOf()) {
      throw new ValidationError("staff_push.disabled")
    }
    const send: PushSend = { device_id: row.id, payload: testPushPayload() }
    return new StepResponse([send])
  }
)

/**
 * A test push to one of the member's own devices (their settings' "Deneme
 * bildirimi gönder"): sent once, the device's state written as any push's
 * (a gone subscription is dropped). Answers what happened.
 */
export const sendTestPushWorkflow = createWorkflow(
  { name: "staff-push-test", store: false },
  (input: WorkflowData<{ user_id: string; id: string }>) => {
    const sends = testSendStep(input)
    const results = sendPushesStep(sends)
    recordPushOutcomesStep(results)
    // No result: the device was removed meanwhile
    const outcome = transform(
      { results },
      ({ results }: { results: PushResult[] }) => results[0]?.outcome ?? "gone"
    )
    return new WorkflowResponse(outcome)
  }
)
