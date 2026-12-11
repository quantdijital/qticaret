import { MedusaError } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import { testPushPayload } from "../../lib/cp-push/payload"
import { vapidOf } from "../../lib/cp-push/vapid"
import { cpPushIn } from "../modules"
import { ownDevice } from "./devices"
import { recordPushOutcomesStep, sendPushesStep } from "./steps"
import type { PushResult, PushSend } from "./steps"

/** The member's own device, ready for a test push; refused while push is off on this server. */
const testSendStep = createStep(
  "cp-push-test-plan",
  async (input: { user_id: string; id: string }, { container }) => {
    const row = await ownDevice(cpPushIn(container), input.user_id, input.id)
    if (!vapidOf()) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "cp.push_disabled")
    }
    const send: PushSend = { device_id: row.id, payload: testPushPayload() }
    return new StepResponse([send])
  }
)

/**
 * A test push to one of the member's own devices (the account page's
 * "Deneme bildirimi gönder"): sent once, the device's state written as any
 * push's (a gone subscription is dropped). Answers what happened.
 */
export const sendTestPushWorkflow = createWorkflow(
  { name: "cp-push-test", store: false },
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
