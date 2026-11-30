import { Module } from "@medusajs/framework/utils"
import SupportDeskModuleService from "./service"

/** The shops' support requests and their messages (adr/0061 Ek "Destek talepleri"). */
export const SUPPORT_DESK_MODULE = "support_desk"

export default Module(SUPPORT_DESK_MODULE, { service: SupportDeskModuleService })
