import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { aiServicesQuery } from "@/features/ai/api/ai"
import { AssistantSetting } from "@/features/assistant/assistant-setting"
import { useCan } from "@/features/auth/api/staff"
import { hasOwnTextKey, ownKeysShown } from "@/features/settings/ai-own-key"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import { AccountAlert } from "@/features/settings/components/account-form"
import { AiCreditsAlertSetting } from "@/features/settings/components/ai-credits-alert-setting"
import { AiCreditsCard } from "@/features/settings/components/ai-credits-card"
import { AiReviewsCard } from "@/features/settings/components/ai-reviews-card"
import { AiServicesTable } from "@/features/settings/components/ai-services-table"
import { AiStorefrontSearchCard } from "@/features/settings/components/ai-storefront-search-card"
import { errorText } from "@/lib/errors"

export const AI_SETUPS = [
  "ai_credits",
  "ai_reviews",
  "ai_assistant",
  "ai_storefront_search",
  "ai_own_keys",
] as const
export type AiSetupId = (typeof AI_SETUPS)[number]

export const isAiSetup = (id: string): id is AiSetupId =>
  (AI_SETUPS as readonly string[]).includes(id)

/** The services and whether the shop runs AI on its own keys, as Ayarlar > Yapay zekâ read them. */
function OwnKeys({ storefront }: { storefront: boolean }) {
  const { t } = useTranslation()
  const services = useQuery(aiServicesQuery())
  // Whether the server can seal a key; one that may not read the accounts is not stopped by it
  const mayReadAccounts = useCan("accounts")
  const accounts = useQuery({ ...providerAccountsQuery(), enabled: mayReadAccounts })
  const data = services.data
  if (services.isError) {
    return (
      <ErrorState text={errorText(t, services.error)} onRetry={() => void services.refetch()} />
    )
  }
  if (!data) {
    return <LoadingRows rows={4} />
  }
  const ownKeys = data.flags.own_keys
  const keyConfigured = accounts.data?.key_configured ?? true
  if (storefront) {
    // Only the shop's own key runs it (adr/0077 §7)
    return <AiStorefrontSearchCard ownKey={hasOwnTextKey(data.services, ownKeys)} />
  }
  const table = ownKeysShown(data.services, ownKeys)
  return (
    <div className="flex flex-col gap-4">
      {table === "stored" ? (
        <p className="text-sm text-muted-foreground">{t("ai.notInPlan")}</p>
      ) : null}
      {ownKeys && !keyConfigured ? (
        <AccountAlert provider="" state="not_configured" keyConfigured={false} />
      ) : null}
      {table === "hidden" ? null : (
        <AiServicesTable services={data.services} ownKeys={ownKeys} keyConfigured={keyConfigured} />
      )}
    </div>
  )
}

/**
 * Kurulum for the AI entries: the cards Ayarlar > Yapay zekâ held for
 * each (the credits and their alert, AI on reviews, the panel assistant,
 * search in the shopper's own words, the shop's own keys).
 */
export function AiSetup({ id }: { id: AiSetupId }) {
  switch (id) {
    case "ai_credits":
      return (
        <div className="flex flex-col gap-6">
          <AiCreditsCard />
          <AiCreditsAlertSetting />
        </div>
      )
    case "ai_reviews":
      return <AiReviewsCard />
    case "ai_assistant":
      return <AssistantSetting />
    case "ai_storefront_search":
      return <OwnKeys storefront />
    case "ai_own_keys":
      return <OwnKeys storefront={false} />
  }
}
