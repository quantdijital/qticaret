import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { currentInstance } from "../../../lib/marketplaces/gate"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import type MarketplaceModuleService from "../../../modules/marketplace/service"
import type { CredentialProviderName } from "../../../modules/integration-credentials/providers"
import { marketplaceFlagOf } from "../../../modules/integration-credentials/providers-marketplace"

/**
 * A marketplace account saved here binds its channel to this instance
 * (adr/0092 §10): a copy restored elsewhere runs no job until the account
 * is saved there. The 401/403 streak starts over and a channel suspended
 * for its account opens (the new key was just checked). Undone, the
 * instance bound before comes back. Other providers pass.
 */
export const bindMarketplaceStep = createStep(
  "integration-credentials-bind-marketplace",
  async (provider: CredentialProviderName, { container }) => {
    if (!marketplaceFlagOf(provider)) {
      return new StepResponse(null)
    }
    const marketplace = container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const before = await marketplace.bindInstance(provider, currentInstance())
    return new StepResponse(null, { provider, before })
  },
  async (undo, { container }) => {
    if (!undo) {
      return
    }
    await container
      .resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
      .bindInstance(undo.provider, undo.before)
  }
)
