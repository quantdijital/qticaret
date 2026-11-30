import { Module } from "@medusajs/framework/utils"
import EmailSendingModuleService from "./service"

/** The e-mail relay: shops' SES senders, suppressions, sent messages (adr/0090, docs/27 M1). */
export const EMAIL_SENDING_MODULE = "email_sending"

export default Module(EMAIL_SENDING_MODULE, { service: EmailSendingModuleService })
