import { Module } from "@medusajs/framework/utils"
import MarketingAutomationsModuleService from "./service"

/** Ready-made marketing automations' sends (docs/27 M4). */
export const MARKETING_AUTOMATIONS_MODULE = "marketing_automations"

export default Module(MARKETING_AUTOMATIONS_MODULE, {
  service: MarketingAutomationsModuleService,
})
