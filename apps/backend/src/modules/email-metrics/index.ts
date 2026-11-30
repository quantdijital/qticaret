import { Module } from "@medusajs/framework/utils"
import EmailMetricsModuleService from "./service"

/** Marketing e-mail measurement: counters, and person-level rows only by consent (docs/27 M5). */
export const EMAIL_METRICS_MODULE = "email_metrics"

export default Module(EMAIL_METRICS_MODULE, { service: EmailMetricsModuleService })
