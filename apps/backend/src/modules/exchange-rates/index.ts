import { Module } from "@medusajs/framework/utils"
import ExchangeRatesModuleService from "./service"

/** Exchange rates and the international currency's price runs (docs/24 §3 D1-2). */
export const EXCHANGE_RATES_MODULE = "exchangeRates"

export default Module(EXCHANGE_RATES_MODULE, {
  service: ExchangeRatesModuleService,
})
