import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Gauge } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { aiServicesQuery } from "@/features/ai/api/ai"
import { AiAcceptanceCard } from "@/features/settings/components/ai-acceptance-card"
import { EmailCreditsCard } from "@/features/email-credits/components/email-credits-card"
import { AiGuidanceTab } from "@/features/settings/components/ai-guidance-tab"
import { AiNotesCard } from "@/features/settings/components/ai-notes-card"
import { AiScenesCard } from "@/features/settings/components/ai-scenes-card"
import { AiUsageCard } from "@/features/settings/components/ai-usage-card"
import { AiUsageReportTab } from "@/features/settings/components/ai-usage-report"
import { AiCreditsLowBanner } from "@/features/ai/components/ai-credits-low-banner"
import { mayReadCredits } from "@/features/ai/api/credits"
import { useStaff } from "@/features/auth/api/staff"
import { SettingsTabs } from "@/features/settings/components/settings-tabs"
import { errorText } from "@/lib/errors"
import { purchasesAllowed } from "@/lib/connection"

/**
 * Settings > Yapay zekâ (adr/0071 §13): the shop's own scenes for
 * "Sahneye yerleştir" (Aşama 7), its notes and this month's use; the
 * credits, the own keys and the AI switches are extensions (2026-12-12). The longer words sit behind (i). Which service does which work
 * is the server's, the choice is made where the work is. A second tab
 * holds the shop's writing guidance (adr/0074 §2); a third, owner and
 * admin only, the usage by task, staff member and day ("Kullanım").
 */
export function AiPage() {
  const { t } = useTranslation()
  // "Yapay zekâ kullanımı" names staff members and their credits: owner and admin only
  const managers = mayReadCredits(useStaff()?.role)
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("ai.title")} description={t("ai.description")} />
      <SettingsTabs
        label={t("ai.title")}
        tabs={[
          { key: "services", label: t("ai.tabs.services"), content: <AiServicesTab /> },
          { key: "writing", label: t("ai.tabs.writing"), content: <AiGuidanceTab /> },
          ...(managers
            ? [{ key: "usage", label: t("ai.tabs.usage"), content: <AiUsageReportTab /> }]
            : []),
        ]}
      />
    </div>
  )
}

/**
 * What AI runs on and this month's use: the credits warning, the e-mail
 * credits, the shop's notes and scenes, the use and its acceptance. The
 * credits, the own keys and the AI switches (reviews, the assistant,
 * storefront search) are extensions since 2026-12-12.
 */
function AiServicesTab() {
  const { t } = useTranslation()
  const services = useQuery(aiServicesQuery())
  const data = services.data
  const ownKeys = data?.flags.own_keys ?? false
  const platform = data?.services.some((service) => service.funding === "platform_credit") ?? false

  return (
    <div className="flex flex-col gap-6">
      {services.isError ? (
        <ErrorState text={errorText(t, services.error)} onRetry={() => void services.refetch()} />
      ) : !data ? (
        <LoadingRows />
      ) : (
        <>
          <AiCreditsLowBanner />
          {/* Credits are the way AI runs; neither they nor a key: say so once */}
          {!platform && !ownKeys ? (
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
          <EmailCreditsCard />
          <AiNotesCard />
          <AiScenesCard />
          <AiUsageCard />
          <AiAcceptanceCard />
        </>
      )}
    </div>
  )
}
