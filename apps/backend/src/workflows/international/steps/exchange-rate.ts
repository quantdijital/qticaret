import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../../lib/errors"
import { suspiciousMove } from "../../../lib/exchange-rates/plan"
import { exchangeRateSource } from "../../../lib/exchange-rates/source"
import { EXCHANGE_RATES_MODULE } from "../../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../../modules/exchange-rates/service"
import type { InternationalSettings } from "../../../modules/platform-settings/sections"

/** The rate a run prices with: the stored row's values as the settings pick them. */
export interface PickedRate {
  currency: string
  source: string
  rate_date: string
  rate_type: InternationalSettings["rate_type"]
  rate: string
}

/**
 * Today's rates fetched from the source (the TCMB) and stored (docs/24
 * §3 D1-2). Refused, so the last rate stays in use, when the sheet lacks
 * the currency or the rate moved more than a day's limit from the last
 * one stored. A row this step created goes again if a later step fails.
 */
export const fetchExchangeRateStep = createStep(
  "international-fetch-exchange-rate",
  async (input: { settings: InternationalSettings; at: string }, { container }) => {
    const rates = container.resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
    const { currency, rate_type: rateType } = input.settings
    const last = await rates.lastRate(currency)
    const sheet = await exchangeRateSource().latest()
    const fresh = sheet.rates[currency]
    if (!fresh) {
      throw new ValidationError("exchange_rates.currency_missing", { values: { currency } })
    }
    if (suspiciousMove(last ? last[rateType] : null, fresh[rateType])) {
      throw new ValidationError("exchange_rates.rate_jump", { values: { currency } })
    }
    const { created } = await rates.storeSheet(sheet, [currency], new Date(input.at))
    const picked: PickedRate = {
      currency,
      source: sheet.source,
      rate_date: sheet.rate_date,
      rate_type: rateType,
      rate: fresh[rateType],
    }
    return new StepResponse(picked, created)
  },
  async (created: string[] | undefined, { container }) => {
    if (!created?.length) {
      return
    }
    await container
      .resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
      .deleteExchangeRates(created)
  }
)
