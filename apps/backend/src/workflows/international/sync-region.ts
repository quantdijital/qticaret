import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import { createRegionsWorkflow, updateRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { INTERNATIONAL_MARKET, planRegion } from "../../lib/international/region"
import type { CountryRow, RegionPlan } from "../../lib/international/region"
import { logger } from "../../lib/logging"
import type { InternationalSettings } from "../../modules/platform-settings/sections"

/** The shop's international region, told by its metadata; null when none was made yet. */
export async function internationalRegion(
  container: MedusaContainer
): Promise<{ id: string; currency_code: string } | null> {
  const regions = await container
    .resolve(Modules.REGION)
    .listRegions({}, { select: ["id", "currency_code", "metadata"], take: null })
  const found = regions.find((region) => region.metadata?.["market"] === INTERNATIONAL_MARKET)
  return found ? { id: found.id, currency_code: found.currency_code } : null
}

/**
 * What the international region should become, read only: the region
 * found by its metadata, every country and the region holding it.
 */
export const planInternationalRegionStep = createStep(
  "international-plan-region",
  async (input: { settings: InternationalSettings }, { container }) => {
    const existing = await internationalRegion(container)
    const countries = (await container
      .resolve(Modules.REGION)
      .listCountries({}, { select: ["iso_2", "region_id"], take: null })) as unknown as CountryRow[]
    const plan = planRegion(input.settings, existing, countries)
    if (plan.action !== "none" && plan.skipped.length > 0) {
      // A country another region holds stays there; the owner moves it if they want
      logger.info({ event: "international.countries_skipped", skipped: plan.skipped })
    }
    return new StepResponse(plan)
  }
)

/**
 * The international region made or brought in line with the settings
 * (docs/24 §3 D1-1): its one currency, its countries (never Turkey), its
 * card provider (`region_payment_provider`) and its tax-inclusive price
 * preference. Medusa's region workflows do the writing, and undo it when a
 * later step fails. Running it again with the same settings changes nothing.
 */
export const syncInternationalRegionWorkflow = createWorkflow(
  "international-sync-region",
  (input: { settings: InternationalSettings }) => {
    const plan = planInternationalRegionStep(input)
    when("international-region-create", { plan }, ({ plan }) => plan.action === "create").then(
      () => {
        createRegionsWorkflow.runAsStep({
          input: transform({ plan }, ({ plan }) => ({
            regions: [(plan as Extract<RegionPlan, { action: "create" }>).data],
          })),
        })
      }
    )
    when("international-region-update", { plan }, ({ plan }) => plan.action === "update").then(
      () => {
        updateRegionsWorkflow.runAsStep({
          input: transform({ plan }, ({ plan }) => {
            const update = plan as Extract<RegionPlan, { action: "update" }>
            return { selector: { id: update.id }, update: update.data }
          }),
        })
      }
    )
    return new WorkflowResponse(plan)
  }
)
