import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Gauge } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { aiServicesQuery } from "@/features/ai/api/ai"
import { AssistantSetting } from "@/features/assistant/assistant-setting"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import { AccountAlert } from "@/features/settings/components/account-form"
import { AiAcceptanceCard } from "@/features/settings/components/ai-acceptance-card"
import { AiCreditsCard } from "@/features/settings/components/ai-credits-card"
import { EmailCreditsCard } from "@/features/email-credits/components/email-credits-card"
import { AiGuidanceTab } from "@/features/settings/components/ai-guidance-tab"
import { AiNotesCard } from "@/features/settings/components/ai-notes-card"
import { AiReviewsCard } from "@/features/settings/components/ai-reviews-card"
import { AiScenesCard } from "@/features/settings/components/ai-scenes-card"
import { hasOwnTextKey, ownKeysShown } from "@/features/settings/ai-own-key"
import { AiStorefrontSearchCard } from "@/features/settings/components/ai-storefront-search-card"
import { AiServicesTable } from "@/features/settings/components/ai-services-table"
import { AiUsageCard } from "@/features/settings/components/ai-usage-card"
import { AiUsageReportTab } from "@/features/settings/components/ai-usage-report"
import { AiCreditsAlertSetting } from "@/features/settings/components/ai-credits-alert-setting"
import { AiCreditsLowBanner } from "@/features/ai/components/ai-credits-low-banner"
import { mayReadCredits } from "@/features/ai/api/credits"
import { useCan, useStaff } from "@/features/auth/api/staff"
import { SettingsTabs } from "@/features/settings/components/settings-tabs"
import { errorText } from "@/lib/errors"
import { purchasesAllowed } from "@/lib/connection"

/**
 * Settings > Yapay zekâ (adr/0071 §13): the AI services the shop can
 * connect with its own key in one compact table, the platform's credits
 * while they are offered (adr/0085 §5), the switch for AI on
 * reviews and questions (Aşama 9) and the one for search in the shopper's
 * own words (adr/0077 §7) in a line each, the shop's own scenes for
 * "Sahneye yerleştir" (Aşama 7), and this month's use under
 * them. The longer words sit behind (i). Which service does which work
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

/** The services, the reviews switch, the scenes and this month's use. */
function AiServicesTab() {
  const { t } = useTranslation()
  const services = useQuery(aiServicesQuery())
  // Whether the server can seal a key; one that may not read the accounts is not stopped by it
  const mayReadAccounts = useCan("accounts")
  const accounts = useQuery({ ...providerAccountsQuery(), enabled: mayReadAccounts })
  const data = services.data
  const ownKeys = data?.flags.own_keys ?? false
  const keyConfigured = accounts.data?.key_configured ?? true
  const keyTable = data ? ownKeysShown(data.services, ownKeys) : "hidden"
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
          {keyTable === "stored" ? (
            <p className="text-sm text-muted-foreground">{t("ai.notInPlan")}</p>
          ) : null}
          {/* The server cannot seal a key: once for the page, not on every row */}
          {ownKeys && !keyConfigured ? (
            <AccountAlert provider="" state="not_configured" keyConfigured={false} />
          ) : null}
          {keyTable === "hidden" ? null : (
            <AiServicesTable
              services={data.services}
              ownKeys={ownKeys}
              keyConfigured={keyConfigured}
            />
          )}
          <AiCreditsCard />
          <AiCreditsAlertSetting />
          <EmailCreditsCard />
          <AiReviewsCard />
          <AssistantSetting />
          <AiNotesCard />
          {/* Only the shop's own key runs it (adr/0077 §7): no key granted, nothing to turn on */}
          {ownKeys ? (
            <AiStorefrontSearchCard ownKey={hasOwnTextKey(data.services, ownKeys)} />
          ) : null}
          <AiScenesCard />
          <AiUsageCard />
          <AiAcceptanceCard />
        </>
      )}
    </div>
  )
}
