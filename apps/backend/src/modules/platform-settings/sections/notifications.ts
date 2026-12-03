import { z } from "@medusajs/framework/zod"
import { ISSUE_EMAIL_MODES } from "../../../lib/marketplaces/issues"
import type { IssueEmailMode } from "../../../lib/marketplaces/issues"
import { defineSection } from "./define"

export interface NotificationSettings {
  /** Staff who get the shop's alerts by e-mail; none: the panel's bell only. */
  staff_emails: string[]
  alert_new_order: boolean
  /** An order placed with bank transfer waits for the shop to confirm the money. */
  alert_bank_transfer: boolean
  alert_low_stock: boolean
  /** Monday morning's summary of the shop's SEO (docs/14). */
  alert_seo_digest: boolean
  /** A message from the storefront's contact form (adr/0047). */
  alert_contact_message: boolean
  /** Marketplace trouble by e-mail (docs/entegrasyonlar/pazaryeri-standardi.md §3): grouped at once, a daily summary, or none. */
  alert_marketplace_issues: IssueEmailMode
  /** Texts the shop sends a day at most (F9.8): a guard on cost and abuse; staff hear at 80%. */
  sms_daily_limit: number
  /** E-mails the shop sends a day at most (F10 M9): a guard on the sender's reputation; staff hear at 80%. */
  email_daily_limit: number
  /**
   * The summary e-mail (Özet e-postası) to the owners and the staff who
   * asked for it: yesterday's or last week's numbers and what waits. Off
   * until the owner turns it on; on by default is this default's one line.
   */
  summary_mode: SummaryMode
  /** The hour it goes, Turkey time (0–23). */
  summary_hour: number
  /** The weekly one's day, ISO (1 Monday … 7 Sunday). */
  summary_weekday: number
  /** A day without orders sends nothing. */
  summary_skip_empty: boolean
}

export const SUMMARY_MODES = ["off", "daily", "weekly", "both"] as const
export type SummaryMode = (typeof SUMMARY_MODES)[number]

/** Who on the staff hears of what by e-mail (F9.7, adr/0036); the bell shows alerts anyway. */
export const notificationsSection = defineSection<NotificationSettings>(
  "notifications",
  {
    staff_emails: z
      .array(z.email({ error: "platform_settings.email_invalid" }).max(254))
      .max(5)
      .refine(
        (emails) => new Set(emails.map((each) => each.toLowerCase())).size === emails.length,
        {
          message: "platform_settings.email_duplicate",
        }
      ),
    alert_new_order: z.boolean(),
    alert_bank_transfer: z.boolean(),
    alert_low_stock: z.boolean(),
    alert_seo_digest: z.boolean(),
    alert_contact_message: z.boolean(),
    alert_marketplace_issues: z.enum(ISSUE_EMAIL_MODES),
    sms_daily_limit: z.number().int().min(1).max(100_000),
    email_daily_limit: z.number().int().min(100).max(200_000),
    summary_mode: z.enum(SUMMARY_MODES),
    summary_hour: z.number().int().min(0).max(23),
    summary_weekday: z.number().int().min(1).max(7),
    summary_skip_empty: z.boolean(),
  },
  {
    staff_emails: [],
    alert_new_order: true,
    alert_bank_transfer: true,
    alert_low_stock: true,
    alert_seo_digest: true,
    alert_contact_message: true,
    alert_marketplace_issues: "instant",
    sms_daily_limit: 500,
    email_daily_limit: 5000,
    // Off: the owner turns it on (setting it to "daily" here is all "on by default" takes)
    summary_mode: "off",
    summary_hour: 8,
    summary_weekday: 1,
    summary_skip_empty: true,
  }
)
