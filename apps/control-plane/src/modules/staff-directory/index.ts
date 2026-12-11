import { Module } from "@medusajs/framework/utils"
import StaffDirectoryModuleService from "./service"

/** The shops' staff e-mails, as keyed hashes, for the app's entry gate (adr/0094 Ek 2026-12-11 §5). */
export const STAFF_DIRECTORY_MODULE = "cp_staff_directory"

export default Module(STAFF_DIRECTORY_MODULE, { service: StaffDirectoryModuleService })
