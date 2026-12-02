import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { eraseMarketplaceBuyer } from "./erasure/marketplace-buyer"

/**
 * A marketplace buyer's KVKK erasure (D6; `erasure/marketplace-buyer.ts`):
 * the orders staff found by the buyer's phone, or name and order number,
 * erased. Nothing is undone on a failure: putting the data back would undo
 * the request; run again, it finishes what is left. The route proves the
 * staff member again first and the audit log keeps who did it.
 */
const eraseMarketplaceBuyerStep = createStep(
  "legal-erase-marketplace-buyer",
  async (input: { order_ids: string[] }, { container }) =>
    new StepResponse(await eraseMarketplaceBuyer(container, input.order_ids, new Date()))
)

export const eraseMarketplaceBuyerWorkflow = createWorkflow(
  "legal-erase-marketplace-buyer",
  (input: { order_ids: string[] }) => {
    // One at a time: two staff erasing the same buyer do not cross
    acquireLockStep({ key: "privacy-request:marketplace-buyer", timeout: 5, ttl: 300 })
    const erased = eraseMarketplaceBuyerStep(input)
    releaseLockStep({ key: "privacy-request:marketplace-buyer" })
    return new WorkflowResponse(erased)
  }
)
