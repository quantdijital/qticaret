import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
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
import { errorSummary, logger } from "../../lib/logging"
import type { InternationalSettings } from "../../modules/platform-settings/sections"
import { internationalSalesReady, internationalSettings } from "./gate"
import { forgetStoreMarkets } from "./markets"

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
    // The section was just saved: the storefront asks its markets afresh
    forgetStoreMarkets()
    const existing = await internationalRegion(container)
    const countries = (await container
      .resolve(Modules.REGION)
      .listCountries({}, { select: ["iso_2", "region_id"], take: null })) as unknown as CountryRow[]
    // Sales on only while the platform's acknowledgement stands (security review H1): a save of
    // the section's other fields after it was withdrawn never gives the region its countries back
    const ready = await internationalSalesReady(container)
    const plan = planRegion(
      { ...input.settings, international_sales: input.settings.international_sales && ready },
      existing,
      countries
    )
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

/** Whether the international region should hold countries (sales on) but does not, or the other way round. */
export function regionOutOfStep(on: boolean, region: { countries: number } | null): boolean {
  if (!region) {
    return on
  }
  return on !== region.countries > 0
}

async function regionCountryCount(
  container: MedusaContainer
): Promise<{ countries: number } | null> {
  const region = await internationalRegion(container)
  if (!region) {
    return null
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "region",
    fields: ["id", "countries.iso_2"],
    filters: { id: region.id },
  })
  const row = data[0] as { countries?: unknown[] | null } | undefined
  return { countries: (row?.countries ?? []).filter(Boolean).length }
}

/**
 * The region brought in line when the platform's acknowledgement
 * (`sales.international_ready`) changes with a plan document (security
 * review H1): withdrawn, the region loses its countries at once, as when
 * the shop turns "Yurt dışı satış" off; given back, a shop whose setting
 * is on gets them again. Nothing is written when the region already
 * agrees. A failure is logged, never the plan document's: the checkout's
 * own gate refuses foreign carts meanwhile.
 */
export async function resyncInternationalRegion(container: MedusaContainer): Promise<boolean> {
  // The platform's plan changed (its acknowledgement among it): markets read afresh
  forgetStoreMarkets()
  try {
    const [settings, ready, region] = await Promise.all([
      internationalSettings(container),
      internationalSalesReady(container),
      regionCountryCount(container),
    ])
    if (!regionOutOfStep(settings.international_sales && ready, region)) {
      return false
    }
    await syncInternationalRegionWorkflow(container).run({
      input: { settings },
    })
    return true
  } catch (error) {
    logger.error({
      event: "international.region_resync_failed",
      err: errorSummary(error),
    })
    return false
  }
}

/** `resyncInternationalRegion` as a step of the plan document's workflow; nothing to undo. */
export const resyncInternationalRegionStep = createStep(
  "international-resync-region",
  async (_input: { after: unknown }, { container }) =>
    new StepResponse(await resyncInternationalRegion(container))
)
