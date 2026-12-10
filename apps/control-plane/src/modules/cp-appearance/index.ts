import { Module } from "@medusajs/framework/utils"
import CpAppearanceModuleService from "./service"

/** The control plane panel's look and its images (adr/0061 §1.4, Ek 2026-12-10). */
export const CP_APPEARANCE_MODULE = "cp_appearance"

export default Module(CP_APPEARANCE_MODULE, { service: CpAppearanceModuleService })
