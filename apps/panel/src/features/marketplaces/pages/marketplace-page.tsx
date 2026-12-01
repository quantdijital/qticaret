import type { ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Store } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useCan } from "@/features/auth/api/staff"
import type { TrendyolAccount } from "@/features/marketplaces/account"
import { CHANNEL_FLAGS, overviewQuery } from "@/features/marketplaces/api"
import type { MarketplaceChannel } from "@/features/marketplaces/api"
import { CatalogCard } from "@/features/marketplaces/components/catalog-card"
import { MappingsCard } from "@/features/marketplaces/components/mappings-card"
import { ChannelSwitch } from "@/features/marketplaces/components/channel-switch"
import { N11AccountForm } from "@/features/marketplaces/components/n11-account-form"
import { TrendyolAccountForm } from "@/features/marketplaces/components/trendyol-account-form"
import type { N11Account } from "@/features/marketplaces/account-n11"
import { useFeatureState } from "@/features/settings/api/features"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import type { ProviderAccount } from "@/features/settings/api/payments"
import { AccountBadges } from "@/features/settings/components/account-badges"
import { accountKey } from "@/features/settings/payments"
import { errorText } from "@/lib/errors"

interface ChannelPage {
  /** The marketplace's own name, as its badge shows it. */
  name: string
  /** The channel's account form (its fields are the marketplace's own). */
  accountForm: (account: ProviderAccount | undefined, keyConfigured: boolean) => ReactNode
}

/** Each channel's own parts of the page; the rest is shared, its texts under `marketplaces.<channel>`. */
const CHANNEL_PAGES: Partial<Record<MarketplaceChannel, ChannelPage>> = {
  trendyol: {
    name: "Trendyol",
    accountForm: (account, keyConfigured) => (
      <TrendyolAccountForm
        key={accountKey(account)}
        account={account as TrendyolAccount | undefined}
        keyConfigured={keyConfigured}
      />
    ),
  },
  n11: {
    name: "N11",
    accountForm: (account, keyConfigured) => (
      <N11AccountForm
        key={accountKey(account)}
        account={account as N11Account | undefined}
        keyConfigured={keyConfigured}
      />
    ),
  },
}

/**
 * Settings > Pazaryerleri > a channel (adr/0092, docs/entegrasyonlar/
 * pazaryeri.md §10), in the order the shop sets it up: the account, then
 * the marketplace's category list, then our categories mapped to it with
 * their required attributes. Without the package's flag one sentence says
 * so. Texts under `marketplaces.<channel>`.
 */
export function MarketplacePage({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const P = `marketplaces.${channel}`
  const page = CHANNEL_PAGES[channel]
  const on = useFeatureState(CHANNEL_FLAGS[channel])
  const accounts = useQuery({ ...providerAccountsQuery(), enabled: on === true })
  const overview = useQuery({ ...overviewQuery(channel), enabled: on === true })
  const canTurnOn = useCan("settings")
  const account = accounts.data?.accounts.find((each) => each.provider === channel)
  const connected = account?.state === "connected" || account?.state === "unverified"

  const header = (
    <>
      <ChannelSwitch channel={channel} />
      <PageHeader
        title={t(`${P}.title`)}
        description={t(`${P}.description`)}
        badge={
          on && accounts.data ? (
            <AccountBadges account={account} name={page?.name ?? channel} />
          ) : null
        }
      />
    </>
  )
  if (on === undefined) {
    return <LoadingRows rows={6} />
  }
  if (!on || !page) {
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
          {page.accountForm(account, accounts.data.key_configured)}
          <CatalogCard channel={channel} overview={overview.data} connected={connected} />
          <MappingsCard channel={channel} ready={overview.data.leaf_categories > 0} />
        </>
      )}
    </div>
  )
}
