import type { MedusaContainer } from "@medusajs/framework/types"
import { marketingSwitchOn } from "../../../lib/marketing-automations/switches"
import { BACK_IN_STOCK_MODULE } from "../../../modules/back-in-stock"
import type BackInStockModuleService from "../../../modules/back-in-stock/service"
import { CART_REMINDERS_MODULE } from "../../../modules/cart-reminders"
import type CartRemindersModuleService from "../../../modules/cart-reminders/service"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../modules/marketing-automations"
import type MarketingAutomationsModuleService from "../../../modules/marketing-automations/service"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type {
  AutomationSettings,
  MarketingSettings,
} from "../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { AUTOMATION_TEMPLATES } from "./send"

type Container = Pick<MedusaContainer, "resolve">

const DAYS = 30

/** The panel's automations, in the order it lists them. */
export const AUTOMATION_KEYS = [
  "welcome",
  "cart_reminder",
  "review_request",
  "winback",
  "price_drop",
  "back_in_stock",
] as const
export type AutomationKey = (typeof AUTOMATION_KEYS)[number]

/** One automation as Pazarlama > Otomasyonlar lists it: aggregate counts only. */
export interface AutomationView {
  key: AutomationKey
  /** Its e-mail, as Ayarlar > Bildirimler edits it. */
  template: string
  enabled: boolean
  /**
   * Where its switch is: `automations` and `marketing` are settings
   * sections' fields; `template` is the message's own switch.
   */
  switch: "automations" | "marketing" | "template"
  /** E-mails sent in the last 30 days. */
  sent_30d: number
}

const TEMPLATES: Readonly<Record<AutomationKey, string>> = {
  ...AUTOMATION_TEMPLATES,
  cart_reminder: "cart.reminder",
  back_in_stock: "stock.back_in_stock",
}

/**
 * Every automation the shop has (docs/27 M4): the four ready-made ones,
 * the abandoned cart reminder (F10.7) and the stock alert (F10.5), each
 * with its switch and how many e-mails it sent in the last 30 days.
 */
export async function automationViews(container: Container): Promise<AutomationView[]> {
  const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000)
  const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const [marketing, automations, counts, reminders, notified, stockText] = await Promise.all([
    settings.getSection("marketing") as Promise<unknown> as Promise<MarketingSettings>,
    settings.getSection("automations") as Promise<unknown> as Promise<AutomationSettings>,
    container
      .resolve<MarketingAutomationsModuleService>(MARKETING_AUTOMATIONS_MODULE)
      .sentCountsSince(since),
    container.resolve<CartRemindersModuleService>(CART_REMINDERS_MODULE).sentSince(since),
    container
      .resolve<BackInStockModuleService>(BACK_IN_STOCK_MODULE)
      .listAndCountStockAlerts(
        { status: "notified", notified_at: { $gte: since } },
        { select: ["id"], take: 1 }
      ),
    container
      .resolve<MessagingModuleService>(MESSAGING_MODULE)
      .templateTextOf("stock.back_in_stock"),
  ])
  const sent: Record<AutomationKey, number> = {
    ...counts,
    cart_reminder: reminders.sent,
    back_in_stock: notified[1],
  }
  return AUTOMATION_KEYS.map((key) => {
    const template = TEMPLATES[key]
    const own = key === "back_in_stock"
    return {
      key,
      template,
      enabled: own
        ? (stockText?.enabled ?? true)
        : marketingSwitchOn(template, marketing, automations),
      switch: own ? "template" : key === "cart_reminder" ? "marketing" : "automations",
      sent_30d: sent[key],
    }
  })
}
