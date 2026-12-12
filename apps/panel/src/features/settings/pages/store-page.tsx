import { useQuery } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { useMobileBar } from "@qticaret/admin-ui/hooks/use-mobile-bar"
import { PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { spanOf } from "@qticaret/admin-ui/lib/page-spans"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { appearanceQuery } from "@/features/settings/api/appearance"
import { sectionQuery } from "@/features/settings/api/sections"
import type { LegalSettings, StoreSettings } from "@/features/settings/api/sections"
import { storeQuery } from "@/features/settings/api/store"
import { LegalIdentityCard } from "@/features/settings/components/legal-identity-card"
import { OpeningHoursCard } from "@/features/settings/components/opening-hours-card"
import { SettingsTabs } from "@/features/settings/components/settings-tabs"
import { ShopNoChip } from "@/features/settings/components/shop-no-chip"
import { SocialAccountsCard } from "@/features/settings/components/social-accounts-card"
import { StoreBrandCard } from "@/features/settings/components/store-brand-card"
import { StoreContactCard } from "@/features/settings/components/store-contact-card"
import { RegionCard } from "@/features/settings/components/store-region-card"
import type { StoreTab } from "@/features/settings/store-tabs"
import { errorText } from "@/lib/errors"

const S = "settings.store"

/**
 * Settings > Store profile (adr/0048, "mağaza bilgileri tek kaynak"): every
 * detail of the shop in one place, read from here by the storefront, the
 * legal texts, e-mails and Google's structured data. In tabs (the owner:
 * no page of cards running down): the brand (name, logos, site icon) and
 * units; how the shop
 * is reached and when; its legal identity; its social accounts. Each card
 * saves its own part.
 */
export function StorePage() {
  const { t } = useTranslation()
  const store = useQuery(storeQuery())
  const section = useQuery(sectionQuery<StoreSettings>("store"))
  const legal = useQuery(sectionQuery<LegalSettings>("legal"))
  const appearance = useQuery(appearanceQuery())
  // On a phone the two copy chips are the page's, under the title: in the top bar they ran off
  // the screen and dragged the page wider (2026-12-12)
  const mobile = useIsMobile()
  const bar = useMobileBar()
  const phone = mobile && bar.host
  const queries = [store, section, legal, appearance]
  const failed = queries.find((query) => query.isError)?.error
  const loaded =
    store.data && section.data && legal.data && appearance.data
      ? {
          store: store.data,
          values: section.data.values,
          legal: legal.data.values,
          appearance: appearance.data.values,
        }
      : null
  const tab = (key: StoreTab, render: (data: NonNullable<typeof loaded>) => ReactNode) => ({
    key,
    label: t(`${S}.tabs.${key}`),
    content: failed ? (
      <ErrorState
        text={errorText(t, failed)}
        onRetry={() => {
          queries.forEach((query) => void query.refetch())
        }}
      />
    ) : loaded ? (
      render(loaded)
    ) : (
      <LoadingRows rows={5} />
    ),
  })
  return (
    <div className="flex flex-col gap-6">
      {/* The support number and the panel address beside the title: read-only, copied with one press */}
      <PageHeader
        title={t(`${S}.title`)}
        description={t(`${S}.subtitle`)}
        action={phone ? undefined : <ShopNoChip />}
      />
      {phone ? (
        <div className="flex flex-col gap-2 empty:hidden">
          <ShopNoChip />
        </div>
      ) : null}
      <SettingsTabs
        label={t(`${S}.title`)}
        tabs={[
          // The brand (name, then logos and site icon in one row) wide; the short region and
          // units on the right, as tall as it (PageGrid stretches a row's cells)
          tab("general", (data) => (
            <PageGrid>
              <StoreBrandCard
                storeId={data.store.id}
                name={data.store.name}
                appearance={data.appearance}
                className={spanOf(8)}
              />
              <RegionCard saved={data.values} className={spanOf(4)} />
            </PageGrid>
          )),
          tab("contact", (data) => (
            <>
              <StoreContactCard store={data.values} legal={data.legal} />
              <OpeningHoursCard saved={data.values} />
            </>
          )),
          tab("legal", (data) => (
            // The ETBİS QR code is a thin row of the identity, beside the ETBİS number
            <LegalIdentityCard
              saved={data.legal}
              qrUrl={data.values.etbis_qr_url}
              hasContact={Boolean(data.values.contact_email ?? data.values.contact_phone)}
            />
          )),
          tab("social", (data) => <SocialAccountsCard saved={data.legal} />),
        ]}
      />
    </div>
  )
}
