import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Gauge } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { aiServicesQuery } from "@/features/ai/api/ai"
import { mayReadCredits } from "@/features/ai/api/credits"
import { AssistantSetting } from "@/features/assistant/assistant-setting"
import { useStaff } from "@/features/auth/api/staff"
import { AiAcceptanceCard } from "@/features/settings/components/ai-acceptance-card"
import { AiCreditsAlertSetting } from "@/features/settings/components/ai-credits-alert-setting"
import { AiCreditsCard } from "@/features/settings/components/ai-credits-card"
import { AiGuidanceTab } from "@/features/settings/components/ai-guidance-tab"
import { AiNotesCard } from "@/features/settings/components/ai-notes-card"
import { AiScenesCard } from "@/features/settings/components/ai-scenes-card"
import { AiUsageCard } from "@/features/settings/components/ai-usage-card"
import { AiUsageReportTab } from "@/features/settings/components/ai-usage-report"
import { purchasesAllowed } from "@/lib/connection"

/**
 * Yapay zekâ kredisi's Ayarlar: the credits and their alert, then this
 * month's use and, for the owner and admins, the use by task, staff
 * member and day (Ayarlar > Yapay zekâ's "Kullanım" until 2026-12-12).
 */
export function AiCreditsSetup() {
  // "Yapay zekâ kullanımı" names staff members and their credits: owner and admin only
  const managers = mayReadCredits(useStaff()?.role)
  return (
    <div className="flex flex-col gap-6">
      <AiCreditsCard />
      <AiCreditsAlertSetting />
      <AiUsageCard />
      {managers ? <AiUsageReportTab /> : null}
    </div>
  )
}

/** Panel yardımcısı's Ayarlar: the switch, then the shop's notes it reads on every turn. */
export function AiAssistantSetup() {
  return (
    <div className="flex flex-col gap-6">
      <AssistantSetting />
      <AiNotesCard />
    </div>
  )
}

/**
 * Yazım ve sahneler's Ayarlar: the shop's writing guidance (adr/0074 §2),
 * its scenes for "Sahneye yerleştir" and how often the suggestions are
 * used. Without credits or a key nothing writes: said once, on top.
 */
export function AiWritingSetup() {
  const { t } = useTranslation()
  const data = useQuery(aiServicesQuery()).data
  const none =
    data !== undefined &&
    !data.flags.own_keys &&
    !data.services.some((service) => service.funding === "platform_credit")
  return (
    <div className="flex flex-col gap-6">
      {none ? (
        <Alert role="status" className="border-warning/40 [&>svg]:text-warning-text">
          <Gauge aria-hidden="true" />
          <AlertDescription className="text-foreground">{t("ai.noCredits")}</AlertDescription>
          {purchasesAllowed() ? (
            <AlertAction>
              <Button asChild size="sm" variant="outline">
                <Link to="/settings/subscription">{t("plan.view")}</Link>
              </Button>
            </AlertAction>
          ) : null}
        </Alert>
      ) : null}
      <AiGuidanceTab />
      <AiScenesCard />
      <AiAcceptanceCard />
    </div>
  )
}
