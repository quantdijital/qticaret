import { Module } from "@medusajs/framework/utils"
import EmailOutboxModuleService from "./service"

/** E-mails waiting for the control plane's relay (docs/27 M1, adr/0090 §3). */
export const EMAIL_OUTBOX_MODULE = "email_outbox"

export default Module(EMAIL_OUTBOX_MODULE, { service: EmailOutboxModuleService })
