import { createHash } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { MessageTemplateName } from "../../lib/messaging/templates"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import type { NotificationSettings } from "../../modules/platform-settings/sections"
import type { StaffRole } from "../../lib/staff/permissions"
import { deliver } from "./deliver"
import { staffAudience } from "./staff-audience"
import { MESSAGE_LOADERS } from "./loaders"

/** Which setting turns each staff alert on. */
const SWITCHES = {
  "staff.new_order": "alert_new_order",
  "staff.bank_transfer": "alert_bank_transfer",
  // An order alert: a paid order placed short of stock (adr/0026 Ek 2026-11-06)
  "staff.stock_short": "alert_new_order",
  "staff.payment_issue": "alert_new_order",
  // The orders' own e-mails are what the server refuses (adr/0036 Ek 2026-11-10)
  "staff.smtp_rejections": "alert_new_order",
  "staff.low_stock": "alert_low_stock",
  "staff.seo_digest": "alert_seo_digest",
  "staff.contact_message": "alert_contact_message",
  // "instant", "daily" or "off": the alert's sender decides when; "off" sends nothing
  "staff.marketplace_issues": "alert_marketplace_issues",
} as const satisfies Partial<Record<MessageTemplateName, keyof NotificationSettings>>

export type StaffTemplate = keyof typeof SWITCHES

/**
 * Sends a staff alert by e-mail to each address in Settings >
 * Notifications, when that alert is on (F9.7, adr/0036): once per
 * address (a digest of it is the key), through deliver() as every
 * message. An alert that cannot go is logged; it never fails what
 * raised it.
 */
export async function alertStaff(
  container: Pick<MedusaContainer, "resolve">,
  input: {
    template: StaffTemplate
    resource_id: string
    extra?: Record<string, string>
    /**
     * A closed alert kind (lib/notifications/access.ts): only the addresses
     * of staff whose role sees it on the bell get it (`staffAudience`);
     * `readonly_extra` is what a read-only member gets instead of `extra`.
     */
    audience?: { trigger: string; readonly_extra?: Record<string, string> }
  }
): Promise<number> {
  try {
    const settings = (await container
      .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      .getSection("notifications")) as unknown as NotificationSettings
    const on = settings[SWITCHES[input.template]]
    if (!on || on === "off" || settings.staff_emails.length === 0) {
      return 0
    }
    const recipients = input.audience
      ? await staffAudience(container, settings.staff_emails, input.audience.trigger)
      : settings.staff_emails.map((email) => ({ email, role: null }))
    const load = MESSAGE_LOADERS[input.template] as (typeof MESSAGE_LOADERS)["staff.new_order"]
    const variants = new Map<string, Awaited<ReturnType<typeof load>>>()
    const loadFor = async (role: StaffRole | null) => {
      const plain = role === "readonly" && input.audience?.readonly_extra !== undefined
      const key = plain ? "readonly" : "full"
      if (!variants.has(key)) {
        const extra = plain ? input.audience?.readonly_extra : input.extra
        variants.set(key, await load(container, input.resource_id, extra ?? {}))
      }
      return variants.get(key)
    }
    let sent = 0
    for (const { email, role } of recipients) {
      const loaded = await loadFor(role)
      if (!loaded) {
        continue
      }
      const outcomes = await deliver(container, {
        template: input.template,
        resource: { type: loaded.resourceType, id: input.resource_id },
        recipients: { email },
        receiverId: null,
        vars: loaded.vars,
        key: createHash("sha256").update(email.toLowerCase()).digest("hex").slice(0, 16),
      })
      sent += outcomes.email === "sent" ? 1 : 0
    }
    return sent
  } catch (error) {
    logger.warn({
      event: "messaging.staff_alert_failed",
      template: input.template,
      err: errorSummary(error),
    })
    return 0
  }
}
