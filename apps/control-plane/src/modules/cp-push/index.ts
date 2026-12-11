import { Module } from "@medusajs/framework/utils"
import CpPushModuleService from "./service"

/** Platform staff's push devices (adr/0094 Ek 2026-12-11). */
export const CP_PUSH_MODULE = "cp_push"

export default Module(CP_PUSH_MODULE, { service: CpPushModuleService })
