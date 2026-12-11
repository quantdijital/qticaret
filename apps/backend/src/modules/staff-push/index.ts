import { Module } from "@medusajs/framework/utils"
import StaffPushModuleService from "./service"

/** Staff members' push devices (adr/0094 §4). */
export const STAFF_PUSH_MODULE = "staff_push"

export default Module(STAFF_PUSH_MODULE, { service: StaffPushModuleService })
