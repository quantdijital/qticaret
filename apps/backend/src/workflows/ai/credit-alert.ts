import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { AiCreditsStatus } from "@qticaret/types/control-plane"
import { creditLevelOf, creditsLeft, lowCreditThreshold } from "../../lib/ai/credit-alert"
import type { CreditLevel, CreditWallet } from "../../lib/ai/credit-alert"
import { aiCreditsStatus } from "../../lib/control-plane/ai-credits"
import { errorSummary, logger } from "../../lib/logging"
import { notificationText } from "../../lib/notifications/messages"
import { AI_MODULE } from "../../modules/ai"
import type AiModuleService from "../../modules/ai/service"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import type { AiCreditsSettings } from "../../modules/platform-settings/sections"
import { STAFF_ROLES_MODULE } from "../../modules/staff-roles"
import type StaffRolesModuleService from "../../modules/staff-roles/service"
import { sendMessageWorkflow } from "../messaging/send-message"

type Container = Pick<MedusaContainer, "resolve">

/** The levels that are told: low, and none left. */
export type CreditAlertLevel = "low" | "empty"

/** The warning as the wallet's reader shows it: the level now and the line it is held to. */
export interface CreditAlertView {
  level: CreditLevel
  threshold: number
}

async function settingsOf(container: Container): Promise<AiCreditsSettings> {
  return (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("ai_credits")) as unknown as AiCreditsSettings
}

/** The level and threshold for a wallet; null while the owner turned the warning off. */
export function creditAlertViewOf(
  wallet: CreditWallet,
  settings: AiCreditsSettings
): CreditAlertView | null {
  if (!settings.low_alert) {
    return null
  }
  const threshold = lowCreditThreshold(wallet.plan.granted, settings.low_threshold)
  return { level: creditLevelOf(creditsLeft(wallet), threshold), threshold }
}

/** The warning's view for the shop's own settings; null when off. */
export async function creditAlertView(
  container: Container,
  wallet: CreditWallet
): Promise<CreditAlertView | null> {
  return creditAlertViewOf(wallet, await settingsOf(container))
}

/** One bell alert for the crossing, owner and admin's (`ai.credits_*` in ALERT_ACCESS). */
async function ring(
  container: Container,
  level: CreditAlertLevel,
  key: string,
  values: { left: number; threshold: number }
): Promise<void> {
  await container.resolve(Modules.NOTIFICATION).createNotifications({
    to: "",
    channel: "feed",
    template: "admin-ui",
    trigger_type: `ai.credits_${level}`,
    resource_id: key,
    idempotency_key: `ai.credits_${level}:${key}`,
    data: {
      kind: "ai_credits",
      level,
      ...values,
      ...notificationText(`ai.credits_${level}`, values),
    },
  })
}

/** Each owner's own login, one by one: one failure never keeps it from the others. */
async function mailOwners(
  container: Container,
  level: CreditAlertLevel,
  key: string,
  values: { left: number; threshold: number }
): Promise<void> {
  const owners = await container
    .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
    .listStaffRoles({ role: "owner" }, { select: ["user_id"], take: 50 })
  for (const owner of owners) {
    try {
      await sendMessageWorkflow(container as MedusaContainer).run({
        input: {
          template: "staff.ai_credits",
          resource_id: owner.user_id,
          key,
          extra: { level, left: String(values.left), threshold: String(values.threshold) },
        },
      })
    } catch (error) {
      logger.warn({ event: "ai.credit_alert_mail_failed", err: errorSummary(error) })
    }
  }
}

/**
 * "Kredi azalınca haber ver": reads the wallet (the kept status, which
 * each charge's answer updates; never a poll of its own) and, while the
 * warning is on, tells once per crossing per period: falling below the
 * threshold, then again at none, each a bell alert and an e-mail to the
 * owners. Only a top-up (more credits left than the fewest seen) lowers
 * the level told, without a word, so the next fall tells again; a moved
 * threshold never does. Returns the level told, or null. Never throws: a
 * warning that cannot go is logged and the work that read the wallet goes
 * on; a bell that fails does not keep the e-mails back.
 */
export async function checkAiCredits(
  container: Container,
  read: () => Promise<AiCreditsStatus> = () => aiCreditsStatus()
): Promise<CreditAlertLevel | null> {
  try {
    const status = await read()
    if (!status.available) {
      return null
    }
    const view = await creditAlertView(container, status.balance)
    if (view === null) {
      return null
    }
    const period = status.balance.plan.renews_on
    const left = creditsLeft(status.balance)
    const ai = container.resolve<AiModuleService>(AI_MODULE)
    if (view.level === "ok") {
      await ai.settleCreditAlert(period, "ok", left)
      return null
    }
    const crossing = await ai.raiseCreditAlert(period, view.level, left)
    if (crossing === null) {
      // Told already this crossing; bought back from none to low, the level follows silently
      await ai.settleCreditAlert(period, view.level, left)
      return null
    }
    const key = `${period}:${String(crossing)}`
    const values = { left, threshold: view.threshold }
    try {
      await ring(container, view.level, key, values)
    } catch (error) {
      logger.warn({ event: "ai.credit_alert_bell_failed", err: errorSummary(error) })
    }
    await mailOwners(container, view.level, `${view.level}:${key}`, values)
    return view.level
  } catch (error) {
    logger.warn({ event: "ai.credit_alert_failed", err: errorSummary(error) })
    return null
  }
}
