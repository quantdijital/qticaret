import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import type { CredentialProviderName } from "../../../modules/integration-credentials/providers"
import { marketplaceFlagOf } from "../../../modules/integration-credentials/providers-marketplace"

/**
 * A marketplace account is connected and checked only while the package
 * has its flag (adr/0092 §7, `marketplaces.trendyol`). Off: 403
 * `marketplaces.<provider>_not_in_plan`, before the marketplace is asked or
 * anything is stored. A stored account is not touched; removing one stays
 * open. Other providers pass.
 */
export const guardMarketplaceStep = createStep(
  "integration-credentials-guard-marketplace",
  async (provider: CredentialProviderName, { container }) => {
    const flag = marketplaceFlagOf(provider)
    if (flag) {
      const enabled = await container
        .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
        .isFeatureEnabled(flag)
      if (!enabled) {
        throw new MedusaError(MedusaError.Types.FORBIDDEN, `marketplaces.${provider}_not_in_plan`)
      }
    }
    return new StepResponse(true)
  }
)
