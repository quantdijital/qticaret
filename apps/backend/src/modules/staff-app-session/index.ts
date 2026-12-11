import { Module } from "@medusajs/framework/utils"
import StaffAppSessionModuleService from "./service"

/** The staff app's sessions and their rotating refresh tokens (adr/0094 Ek 2026-12-11). */
export const STAFF_APP_SESSION_MODULE = "staff_app_session"

export default Module(STAFF_APP_SESSION_MODULE, { service: StaffAppSessionModuleService })
