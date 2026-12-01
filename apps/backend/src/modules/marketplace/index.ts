import { Module } from "@medusajs/framework/utils"
import MarketplaceModuleService from "./service"

/** The shop's marketplace channels, category cache and mappings (adr/0092, P2). */
export const MARKETPLACE_MODULE = "marketplace"

export default Module(MARKETPLACE_MODULE, { service: MarketplaceModuleService })
