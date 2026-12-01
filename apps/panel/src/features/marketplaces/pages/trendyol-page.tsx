import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Store } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useCan } from "@/features/auth/api/staff"
import type { TrendyolAccount } from "@/features/marketplaces/account"
import { TRENDYOL_FLAG, trendyolOverviewQuery } from "@/features/marketplaces/api"
import { CatalogCard } from "@/features/marketplaces/components/catalog-card"
import { MappingsCard } from "@/features/marketplaces/components/mappings-card"
import { TrendyolAccountForm } from "@/features/marketplaces/components/trendyol-account-form"
import { useFeatureState } from "@/features/settings/api/features"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import { AccountBadges } from "@/features/settings/components/account-badges"
import { accountKey } from "@/features/settings/payments"
import { errorText } from "@/lib/errors"

const P = "marketplaces.trendyol"

/**
 * Settings > Pazaryerleri > Trendyol (adr/0092, docs/entegrasyonlar/
 * pazaryeri.md §10), in the order the shop sets it up: the account, then
 * Trendyol's category list, then our categories mapped to it with their
 * required attributes. Without the package's flag one sentence says so.
 */
export function TrendyolPage() {
  const { t } = useTranslation()
  const on = useFeatureState(TRENDYOL_FLAG)
  const accounts = useQuery({ ...providerAccountsQuery(), enabled: on === true })
  const overview = useQuery({ ...trendyolOverviewQuery(), enabled: on === true })
  const canTurnOn = useCan("settings")
  const account = accounts.data?.accounts.find((each) => each.provider === "trendyol") as
    TrendyolAccount | undefined
  const connected = account?.state === "connected" || account?.state === "unverified"

  const header = (
    <PageHeader
      title={t(`${P}.title`)}
      description={t(`${P}.description`)}
      badge={on && accounts.data ? <AccountBadges account={account} name="Trendyol" /> : null}
    />
  )
  if (on === undefined) {
    return <LoadingRows rows={6} />
  }
  if (!on) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <section className="flex flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center shadow-card">
          <Store className="size-8 text-muted-foreground" aria-hidden="true" />
          <p className="max-w-md text-sm text-muted-foreground">{t(`${P}.off`)}</p>
          {canTurnOn ? (
            <Button asChild variant="outline">
              <Link to="/settings/subscription">{t(`${P}.seePlan`)}</Link>
            </Button>
          ) : null}
        </section>
      </div>
    )
  }
  const failed = accounts.error ?? overview.error
  return (
    <div className="flex flex-col gap-6">
      {header}
      {failed ? (
        <ErrorState
          text={errorText(t, failed)}
          onRetry={() => {
            void accounts.refetch()
            void overview.refetch()
          }}
        />
      ) : !accounts.data || !overview.data ? (
        <LoadingRows rows={6} />
      ) : (
        <>
          <TrendyolAccountForm
            key={accountKey(account)}
            account={account}
            keyConfigured={accounts.data.key_configured}
          />
          <CatalogCard overview={overview.data} connected={connected} />
          <MappingsCard ready={overview.data.leaf_categories > 0} />
        </>
      )}
    </div>
  )
}
