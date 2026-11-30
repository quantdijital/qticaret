import { Module } from "@medusajs/framework/utils"
import MailboxModuleService from "./service"

/** Mailboxes on the shops' domains: domains, mailboxes, requests for more (docs/27 M7). */
export const MAILBOX_MODULE = "mailbox"

export default Module(MAILBOX_MODULE, { service: MailboxModuleService })
