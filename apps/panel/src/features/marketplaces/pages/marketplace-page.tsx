import type { ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, useSearch } from "@tanstack/react-router"
import { Store } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useCan } from "@/features/auth/api/staff"
import type { TrendyolAccount } from "@/features/marketplaces/account"
import { CHANNEL_FLAGS, overviewQuery } from "@/features/marketplaces/api"
import type { MarketplaceChannel } from "@/features/marketplaces/api"
import { CHANNEL_NAMES } from "@/features/marketplaces/channels"
import { BrandsCard } from "@/features/marketplaces/components/brands-card"
import { CatalogCard } from "@/features/marketplaces/components/catalog-card"
import { ClaimsTab } from "@/features/marketplaces/components/claims-tab"
import { IssuesTab } from "@/features/marketplaces/components/issues-tab"
import { FulfillmentModeCard } from "@/features/marketplaces/components/fulfillment-mode-card"
import { InvoiceSettingsCard } from "@/features/marketplaces/components/invoice-settings-card"
import { ListingSettingsCard } from "@/features/marketplaces/components/listing-settings-card"
import { PriceRuleCard } from "@/features/marketplaces/components/price-rule-card"
import { MappingsCard } from "@/features/marketplaces/components/mappings-card"
import { ChannelPauseCard } from "@/features/marketplaces/components/channel-pause-card"
import { ChannelSwitch } from "@/features/marketplaces/components/channel-switch"
import { N11AccountForm } from "@/features/marketplaces/components/n11-account-form"
import { ProductsTab } from "@/features/marketplaces/components/products-tab"
import { ImportEntry } from "@/features/marketplaces/import/import-entry"
import { QuestionsTab } from "@/features/marketplaces/components/questions-tab"
import { SettlementsTab } from "@/features/marketplaces/components/settlements-tab"
import { StatusLine } from "@/features/marketplaces/components/status-line"
import { TrendyolAccountForm } from "@/features/marketplaces/components/trendyol-account-form"
import { statusQuery } from "@/features/marketplaces/listings-api"
import { marketplaceSearch } from "@/features/marketplaces/page-search"
import { useFeatureState } from "@/features/settings/api/features"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import type { ProviderAccount } from "@/features/settings/api/payments"
import { AccountBadges } from "@/features/settings/components/account-badges"
import { SettingsTabs } from "@/features/settings/components/settings-tabs"
import { accountKey } from "@/features/settings/payments"
import { errorText } from "@/lib/errors"
import { purchasesAllowed } from "@/lib/connection"

interface ChannelPage {
  /** The channel's account form (its fields are the marketplace's own). */
  accountForm: (account: ProviderAccount | undefined, keyConfigured: boolean) => ReactNode
  /** Products are sent from here (T-P3); without it the Products tab only shows their state. */
  listings: boolean
  /** Customer questions and the settlement statement are read here (T-P9). */
  finance: boolean
  /** Returns are decided here (T-P8). */
  claims: boolean
}

/** Each channel's own parts of the page; the rest is shared, its texts under `marketplaces.<channel>`. */
const CHANNEL_PAGES: Partial<Record<MarketplaceChannel, ChannelPage>> = {
  trendyol: {
    listings: true,
    finance: true,
    claims: true,
    accountForm: (account, keyConfigured) => (
      <TrendyolAccountForm
        key={accountKey(account)}
        account={account as TrendyolAccount | undefined}
        keyConfigured={keyConfigured}
      />
    ),
  },
  n11: {
    listings: true,
    finance: false,
    claims: false,
    accountForm: (account, keyConfigured) => (
      <N11AccountForm key={accountKey(account)} account={account} keyConfigured={keyConfigured} />
    ),
  },
}

/**
 * Settings > Pazaryerleri > a channel (adr/0092; pazaryeri-standardi.md
 * §3): the same tabs on every channel, "Son eşitleme" above them. Genel is
 * the account and the category list; Ürünler sends products; Sorunlar
 * lists what went wrong with the marketplace's own words; Eşleme maps
 * categories, brands and the listing settings. Without the package's flag
 * one sentence says so.
 */
export function MarketplacePage({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const P = `marketplaces.${channel}`
  const page = CHANNEL_PAGES[channel]
  const name = CHANNEL_NAMES[channel]
  // Either channel's route: both read their address with `marketplaceSearch`
  const address: unknown = useSearch({ strict: false })
  const search = marketplaceSearch(
    typeof address === "object" && address !== null ? (address as Record<string, unknown>) : {}
  )
  const on = useFeatureState(CHANNEL_FLAGS[channel])
  const accounts = useQuery({ ...providerAccountsQuery(), enabled: on === true })
  const overview = useQuery({ ...overviewQuery(channel), enabled: on === true })
  const status = useQuery({ ...statusQuery(channel), enabled: on === true })
  const canTurnOn = useCan("settings")
  // T-P8: the claims are the order handlers' (read-only does not see them); Trendyol only for now
  const canSeeClaims = useCan("orders") && page?.claims === true
  // The statement is private like the plan (owner and admin); the audit probe is the same roles
  const canSeeMoney = useCan("audit")
  const account = accounts.data?.accounts.find((each) => each.provider === channel)
  const connected = account?.state === "connected" || account?.state === "unverified"

  const header = (
    <>
      <ChannelSwitch channel={channel} />
      <PageHeader
        title={t(`${P}.title`)}
        description={t(`${P}.description`)}
        badge={on && accounts.data ? <AccountBadges account={account} name={name} /> : null}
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
          {canTurnOn && purchasesAllowed() ? (
            <Button asChild variant="outline">
              <Link to="/settings/subscription">{t(`${P}.seePlan`)}</Link>
            </Button>
          ) : null}
        </section>
      </div>
    )
  }
  const failed = accounts.error ?? overview.error
  if (failed || !accounts.data || !overview.data) {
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
        ) : (
          <LoadingRows rows={6} />
        )}
      </div>
    )
  }
  const T = "marketplaces.tabs"
  return (
    <div className="flex flex-col gap-6">
      {header}
      <StatusLine channel={channel} />
      <SettingsTabs
        label={t(`${T}.label`, { name })}
        tabs={[
          {
            key: "general",
            label: t(`${T}.general`),
            content: (
              <div className="flex flex-col gap-6">
                {page.accountForm(account, accounts.data.key_configured)}
                <ChannelPauseCard channel={channel} />
                <CatalogCard channel={channel} overview={overview.data} connected={connected} />
              </div>
            ),
          },
          {
            key: "products",
            label: t(`${T}.products`),
            content: (
              <div className="flex flex-col gap-4">
                <ImportEntry channel={channel} />
                <ProductsTab channel={channel} writable={page.listings} />
              </div>
            ),
          },
          ...(page.finance
            ? [
                {
                  key: "questions",
                  label: t(`${T}.questions`),
                  content: <QuestionsTab channel={channel} />,
                },
                ...(canSeeMoney
                  ? [
                      {
                        key: "settlements",
                        label: t(`${T}.settlements`),
                        content: <SettlementsTab channel={channel} />,
                      },
                    ]
                  : []),
              ]
            : []),
          {
            key: "issues",
            label: t(`${T}.issues`),
            count: status.data?.open_issues,
            content: <IssuesTab channel={channel} trigger={search.trigger ?? null} />,
          },
          ...(canSeeClaims
            ? [
                {
                  key: "claims",
                  label: t(`${T}.claims`),
                  content: <ClaimsTab channel={channel} />,
                },
              ]
            : []),
          {
            key: "mapping",
            label: t(`${T}.mapping`),
            content: (
              <div className="flex flex-col gap-6">
                <MappingsCard channel={channel} ready={overview.data.leaf_categories > 0} />
                {page.listings ? (
                  <>
                    <BrandsCard channel={channel} />
                    <ListingSettingsCard channel={channel} />
                    <FulfillmentModeCard channel={channel} />
                    <InvoiceSettingsCard channel={channel} />
                    <PriceRuleCard channel={channel} />
                  </>
                ) : null}
              </div>
            ),
          },
        ]}
      />
    </div>
  )
}
