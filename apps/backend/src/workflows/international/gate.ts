import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../lib/errors"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import { INTERNATIONAL_SALES_READY } from "../../modules/platform-settings/features"
import type { InternationalSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"

const service = (container: MedusaContainer) =>
  container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)

/** Whether the platform has acknowledged the legal preconditions (docs/24 D1 "Ön koşul"). */
export const internationalSalesReady = (container: MedusaContainer): Promise<boolean> =>
  service(container).isFeatureEnabled(INTERNATIONAL_SALES_READY)

/** The international settings as stored. */
export async function internationalSettings(
  container: MedusaContainer
): Promise<InternationalSettings> {
  return (await service(container).getSection("international")) as unknown as InternationalSettings
}

/**
 * Whether the shop sells abroad now: its "Yurt dışı satış" setting on and
 * the platform's acknowledgement still in force. The rate job and the
 * storefront go by this, so a withdrawn acknowledgement stops both at once.
 */
export async function internationalSalesOn(container: MedusaContainer): Promise<boolean> {
  const [settings, ready] = await Promise.all([
    internationalSettings(container),
    internationalSalesReady(container),
  ])
  return settings.international_sales && ready
}

/**
 * A save that asks for "Yurt dışı satış" on is refused until the platform
 * admin has set `sales.international_ready` (English contracts E1 done,
 * the lawyer's and accountant's answers in: docs/24 §3 D1, §8.4). Any
 * other save of the section goes on. Reads only.
 */
export const assertInternationalGateStep = createStep(
  "international-assert-gate",
  async (input: { section: string; values: Record<string, unknown> }, { container }) => {
    if (input.section !== "international" || input.values["international_sales"] !== true) {
      return new StepResponse(true)
    }
    if (!(await internationalSalesReady(container))) {
      throw new ValidationError("international.legal_not_ready", {
        field: "international_sales",
      })
    }
    return new StepResponse(true)
  }
)
