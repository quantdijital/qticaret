import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { panelUrl } from "../../../lib/env"
import { errorSummary, logger } from "../../../lib/logging"
import { isQuiet, summaryFor } from "../../../lib/messaging/summary/content"
import type { SummaryFacts } from "../../../lib/messaging/summary/content"
import {
  dailyPeriod,
  duePeriods,
  turkishWeekday,
  weeklyPeriod,
} from "../../../lib/messaging/summary/period"
import type { SummaryKind, SummaryPeriod } from "../../../lib/messaging/summary/period"
import { summaryRecipients } from "../../../lib/messaging/summary/recipients"
import type { SummaryRecipient } from "../../../lib/messaging/summary/recipients"
import { summaryOffUrl } from "../../../lib/messaging/summary/token"
import type { StaffSummaryVars } from "../../../lib/messaging/summary/types"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type { NotificationSettings } from "../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { STAFF_ROLES_MODULE } from "../../../modules/staff-roles"
import type StaffRolesModuleService from "../../../modules/staff-roles/service"
import { deliver } from "../deliver"
import type { SendOutcome } from "../deliver"
import { readSummaryFacts } from "./read"

type Container = Pick<MedusaContainer, "resolve">

/** The resource a summary send is kept under: kind, period and member, ids only. */
export const summaryResourceId = (kind: SummaryKind, period: string, userId: string): string =>
  `${kind}:${period}:${userId}`

/** The shop's numbers could not all be read: the period is given back, not sent. */
class SummaryIncomplete extends Error {}

/** Outcomes that give the period back for the next run (within the late window). */
const RETRIED: ReadonlySet<SendOutcome | undefined> = new Set(["failed", "over_quota", undefined])

const notificationsOf = async (container: Container) =>
  (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("notifications")) as unknown as NotificationSettings

/** The staff who get it now: users with a role, by their own word (owners by default). */
export async function summaryRecipientsOf(
  container: Container,
  only?: { user_id: string; anyway?: boolean }
): Promise<SummaryRecipient[]> {
  const users = await container
    .resolve(Modules.USER)
    .listUsers(only ? { id: only.user_id } : {}, { select: ["id", "email"], take: null })
  const ids = users.map((user) => user.id)
  const [roles, prefs] = await Promise.all([
    container.resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE).rolesOf(ids),
    container.resolve<MessagingModuleService>(MESSAGING_MODULE).summaryPrefsOf(ids),
  ])
  if (!only?.anyway) {
    return summaryRecipients(users, roles, prefs)
  }
  // A sample goes to the member asking, subscribed or not; in their language
  const asking = new Map(
    ids.map((id) => [id, { subscribed: true, locale: prefs.get(id)?.locale ?? "tr" }])
  )
  return summaryRecipients(users, roles, asking)
}

/** Whether a mail carries the week's tip: the weekly one, or a daily-only shop's on its weekday. */
export const tipWanted = (kind: SummaryKind, settings: NotificationSettings, now: Date): boolean =>
  kind === "weekly" ||
  (settings.summary_mode === "daily" && turkishWeekday(now) === settings.summary_weekday)

/** The same, the settings read (a send tried again). */
export const tipWantedFor = async (
  container: Container,
  kind: SummaryKind,
  at: Date
): Promise<boolean> => tipWanted(kind, await notificationsOf(container), at)

/** One recipient's mail through the one way every message goes (adr/0036). */
async function deliverSummary(
  container: Container,
  recipient: SummaryRecipient,
  resourceId: string,
  vars: StaffSummaryVars
): Promise<SendOutcome | undefined> {
  const outcomes = await deliver(container, {
    template: "staff.summary",
    resource: { type: "staff_summary", id: resourceId },
    recipients: { email: recipient.email },
    receiverId: null,
    vars,
    locale: recipient.locale,
  })
  return outcomes.email
}

/** The vars of one recipient's summary from the shop's facts. */
export const varsFor = (
  facts: SummaryFacts,
  recipient: SummaryRecipient,
  period: SummaryPeriod,
  options: { sample: boolean; tip: boolean }
): StaffSummaryVars =>
  summaryFor(facts, recipient.role, period, {
    panel: panelUrl(),
    off: summaryOffUrl(recipient.user_id),
    ...options,
  })

export interface SummaryTally {
  sent: number
  quiet: number
  failed: number
}

/**
 * The summaries due now (Özet e-postası), once per period and member: the
 * period is claimed before its send (a restart or a second run finds it
 * taken), given back when the send fails so the next run, within the
 * late window, tries again. The shop's numbers are read once per period,
 * only when someone is due. Nothing of a mail is logged.
 */
export async function sendDueSummaries(
  container: MedusaContainer,
  now: Date = new Date()
): Promise<SummaryTally> {
  const tally: SummaryTally = { sent: 0, quiet: 0, failed: 0 }
  const settings = await notificationsOf(container)
  const periods = duePeriods(settings, now)
  if (periods.length === 0) {
    return tally
  }
  const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
  const recipients = await summaryRecipientsOf(container)
  for (const period of periods) {
    let facts: SummaryFacts | null = null
    for (const recipient of recipients) {
      const claim = await messaging.claimSummaryPeriod(recipient.user_id, period.kind, period.key)
      if (!claim) {
        continue
      }
      let outcome: SendOutcome | undefined
      try {
        facts ??= await readSummaryFacts(container, period, now)
        if (facts.incomplete) {
          // Not "nothing waiting" for want of reading it: the period goes back, a
          // later run within the late window tries again; past it nothing goes
          logger.warn({ event: "messaging.summary_incomplete", kind: period.kind })
          throw new SummaryIncomplete()
        }
        const vars = varsFor(facts, recipient, period, {
          sample: false,
          tip: tipWanted(period.kind, settings, now),
        })
        if (settings.summary_skip_empty && isQuiet(vars)) {
          // Nothing to tell: the period counts as done
          tally.quiet += 1
          continue
        }
        outcome = await deliverSummary(
          container,
          recipient,
          summaryResourceId(period.kind, period.key, recipient.user_id),
          vars
        )
      } catch (error) {
        if (!(error instanceof SummaryIncomplete)) {
          logger.warn({
            event: "messaging.summary_failed",
            kind: period.kind,
            err: errorSummary(error),
          })
        }
      }
      if (RETRIED.has(outcome)) {
        tally.failed += 1
        await messaging.releaseSummaryPeriod(
          recipient.user_id,
          period.kind,
          period.key,
          claim.previous
        )
      } else if (outcome === "sent") {
        tally.sent += 1
      }
    }
  }
  return tally
}

/**
 * A sample to the member asking (the setting's "Şimdi bir örnek gönder"):
 * their own address and their own role's view of the last period, whether
 * or not the summary is on. Not a period's send: it claims nothing.
 */
export async function sendSampleSummary(
  container: MedusaContainer,
  userId: string,
  kind: SummaryKind,
  now: Date = new Date()
): Promise<SendOutcome | "not_staff"> {
  const [recipient] = await summaryRecipientsOf(container, { user_id: userId, anyway: true })
  if (!recipient) {
    return "not_staff"
  }
  const period = kind === "daily" ? dailyPeriod(now) : weeklyPeriod(now)
  const facts = await readSummaryFacts(container, period, now)
  const vars = varsFor(facts, recipient, period, { sample: true, tip: true })
  const outcome = await deliverSummary(
    container,
    recipient,
    `sample:${summaryResourceId(kind, period.key, userId)}:${String(now.getTime())}`,
    vars
  )
  return outcome ?? "failed"
}
