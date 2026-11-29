import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../lib/errors"
import { ratesStale } from "../../lib/exchange-rates/freshness"
import { INTERNATIONAL_MARKET } from "../../lib/international/region"
import { EXCHANGE_RATES_MODULE } from "../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../modules/exchange-rates/service"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import { INTERNATIONAL_SALES_READY } from "../../modules/platform-settings/features"
import type { InternationalSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { englishLegalReady } from "../legal/translations"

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
 * Whether a foreign-currency cart may be paid for now: sales on (the
 * shop's setting and the platform's acknowledgement) and the currency's
 * prices from a run young enough (`ratesStale`, security review M2).
 */
export async function internationalSalesOpen(
  container: MedusaContainer,
  currency: string,
  now = new Date()
): Promise<boolean> {
  if (!(await internationalSalesOn(container))) {
    return false
  }
  const run = await container
    .resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
    .lastRun(currency)
  return !ratesStale(run?.applied_at ?? null, now)
}

/** The region's currency when it is the international one; null otherwise. */
const internationalCurrencyOf = async (
  container: MedusaContainer,
  regionId: string
): Promise<string | null> => {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "region",
    fields: ["id", "currency_code", "metadata"],
    filters: { id: regionId },
  })
  const region = data[0] as
    { currency_code?: string | null; metadata?: Record<string, unknown> | null } | undefined
  return region?.metadata?.["market"] === INTERNATIONAL_MARKET
    ? (region.currency_code ?? "").toLowerCase()
    : null
}

/**
 * A cart made in, or moved to, the international region only while the
 * shop sells abroad (security review H1): an emptied region still takes a
 * cart named by its id, and a withdrawn acknowledgement stops new ones.
 * The same check as `/store/markets` (`internationalSalesOpen`): a rate
 * too old opens no foreign cart either (security review of PR #542, I2).
 */
export async function assertRegionSellable(
  container: MedusaContainer,
  regionId: string | null | undefined
): Promise<void> {
  const currency = regionId ? await internationalCurrencyOf(container, regionId) : null
  if (currency === null) {
    return
  }
  if (!(await internationalSalesOpen(container, currency))) {
    throw new ValidationError("international.sales_closed", { field: "region_id" })
  }
}

/**
 * Why a save of the section is refused by the gate; null when it may go on.
 * `ready` is the platform's acknowledgement, `english` whether the shop's
 * English order contracts are approved (`englishLegalReady`), `wasOn`
 * whether sales are on as stored: only turning them on is gated, so with
 * sales on the section's other settings save (security review of PR #550,
 * L1); the checkout keeps checking the texts (`checkout-guard.ts`).
 */
export function internationalGateIssue(
  section: string,
  values: Record<string, unknown>,
  ready: boolean,
  english: boolean,
  wasOn = false
): string | null {
  if (section !== "international" || values["international_sales"] !== true || wasOn) {
    return null
  }
  if (!ready) {
    return "international.legal_not_ready"
  }
  return english ? null : "international.english_legal_missing"
}

/**
 * A save that asks for "Yurt dışı satış" on is refused until the platform
 * admin has set `sales.international_ready` (English contracts E1 done,
 * the lawyer's and accountant's answers in: docs/24 §3 D1, §8.4) and the
 * shop's English pre-information form and distance sales contract are
 * approved for the Turkish versions in force (docs/24 D1 "Ön koşul"). Any
 * other save of the section goes on, a save with sales already on too.
 * Reads only.
 */
export const assertInternationalGateStep = createStep(
  "international-assert-gate",
  async (input: { section: string; values: Record<string, unknown> }, { container }) => {
    // The stored setting, the flag and the texts are read only for a save that asks for sales on
    const asksOn = internationalGateIssue(input.section, input.values, false, false) !== null
    const wasOn = asksOn && (await internationalSettings(container)).international_sales
    const [ready, english] =
      asksOn && !wasOn
        ? await Promise.all([internationalSalesReady(container), englishLegalReady(container)])
        : [true, true]
    const issue = internationalGateIssue(input.section, input.values, ready, english, wasOn)
    if (issue) {
      throw new ValidationError(issue, { field: "international_sales" })
    }
    return new StepResponse(true)
  }
)
