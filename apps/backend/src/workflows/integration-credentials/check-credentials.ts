import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { CredentialProviderName } from "../../modules/integration-credentials/providers"
import { checkStoredAccountStep } from "./steps/check-stored"
import { guardAiOwnKeysStep } from "./steps/guard-ai-own-keys"
import { guardMarketplaceStep } from "./steps/guard-marketplace"

/**
 * "Test the connection" from the panel (adr/0027 §4); an AI service only under
 * `ai.own_keys`, a marketplace only under its package flag (adr/0092 §7).
 */
export const checkIntegrationCredentialsWorkflow = createWorkflow(
  "integration-credentials-check",
  (provider: CredentialProviderName) => {
    guardAiOwnKeysStep(provider)
    guardMarketplaceStep(provider)
    return new WorkflowResponse(checkStoredAccountStep(provider))
  }
)
