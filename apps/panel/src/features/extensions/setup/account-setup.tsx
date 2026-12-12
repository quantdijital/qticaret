import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { useOfferedCarriers } from "@/features/settings/api/carriers"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import type {
  ArasAccount,
  DhlEcomAccount,
  Ga4Account,
  IyzicoAccount,
  MetaAccount,
  NetgsmAccount,
  PaytrAccount,
  PttAccount,
  ProviderAccount,
  SuratAccount,
  YurticiAccount,
} from "@/features/settings/api/payments"
import { ArasSettings } from "@/features/settings/components/aras-settings"
import { CarrierInvoiceCard } from "@/features/settings/components/carrier-invoice-card"
import { DhlEcomSettings } from "@/features/settings/components/dhlecommerce-settings"
import { Ga4Settings } from "@/features/settings/components/ga4-settings"
import { IyzicoSettings } from "@/features/settings/components/iyzico-settings"
import { MetaSettings } from "@/features/settings/components/meta-settings"
import { NetgsmSettings } from "@/features/settings/components/netgsm-settings"
import { PaytrSettings } from "@/features/settings/components/paytr-settings"
import { PreferredProviderRow } from "@/features/settings/components/preferred-provider"
import { PttBarcodeCard } from "@/features/settings/components/ptt-barcode-card"
import { PttChecklist } from "@/features/settings/components/ptt-checklist"
import { PttSettings } from "@/features/settings/components/ptt-settings"
import { ReturnCodeCard } from "@/features/settings/components/return-code-card"
import { SuratSettings } from "@/features/settings/components/surat-settings"
import { YurticiSettings } from "@/features/settings/components/yurtici-settings"
import { accountKey } from "@/features/settings/payments"
import { isCarrier } from "@/features/settings/shipping-carriers"
import { errorText } from "@/lib/errors"

/** The services set up with a provider account (`/admin/integrations/credentials/:provider`). */
export const ACCOUNT_SETUPS = [
  "paytr",
  "iyzico",
  "aras",
  "yurtici",
  "ptt",
  "surat",
  "dhlecommerce",
  "meta",
  "ga4",
  "netgsm",
] as const
export type AccountSetupId = (typeof ACCOUNT_SETUPS)[number]

export const isAccountSetup = (id: string): id is AccountSetupId =>
  (ACCOUNT_SETUPS as readonly string[]).includes(id)

interface FormProps {
  account: ProviderAccount | undefined
  keyConfigured: boolean
  unavailable: readonly string[]
}

/** Each service's own form, the one its settings page held; keyed so a save starts it afresh. */
function AccountForm({
  id,
  account,
  keyConfigured,
  unavailable,
}: FormProps & { id: AccountSetupId }) {
  const common = { keyConfigured }
  switch (id) {
    case "paytr":
      return <PaytrSettings {...common} account={account as PaytrAccount | undefined} />
    case "iyzico":
      return <IyzicoSettings {...common} account={account as IyzicoAccount | undefined} />
    case "aras":
      return <ArasSettings {...common} account={account as ArasAccount | undefined} />
    case "yurtici":
      return <YurticiSettings {...common} account={account as YurticiAccount | undefined} />
    case "ptt":
      return <PttSettings {...common} account={account as PttAccount | undefined} />
    case "surat":
      return <SuratSettings {...common} account={account as SuratAccount | undefined} />
    case "dhlecommerce":
      return (
        <DhlEcomSettings
          {...common}
          account={account as DhlEcomAccount | undefined}
          available={!unavailable.includes("dhlecommerce")}
        />
      )
    case "meta":
      return <MetaSettings {...common} account={account as MetaAccount | undefined} />
    case "ga4":
      return <Ga4Settings {...common} account={account as Ga4Account | undefined} />
    case "netgsm":
      return <NetgsmSettings {...common} account={account as NetgsmAccount | undefined} />
  }
}

/**
 * Kurulum for a service with an account: the form its settings page held
 * (the same hooks, checks and test), then what belongs with it: the
 * preferred card provider when both are connected; a carrier's return
 * code and invoice details, PTT's barcode range and checklist.
 */
export function AccountSetup({ id }: { id: AccountSetupId }) {
  const { t } = useTranslation()
  const query = useQuery(providerAccountsQuery())
  const offered = useOfferedCarriers()
  const carrier = isCarrier(id)
  if (query.isError) {
    return <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
  }
  if (!query.data || (carrier && !offered)) {
    return <LoadingRows rows={4} />
  }
  // A carrier suspended on this server: nothing to set up here
  if (carrier && !offered?.includes(id)) {
    return <p className="text-sm text-muted-foreground">{t("extensions.page.suspended")}</p>
  }
  const accounts = query.data.accounts
  const account = accounts.find((each) => each.provider === id)
  const connectedCards = (["paytr", "iyzico"] as const).filter((card) =>
    accounts.some(
      ({ provider, state }) =>
        provider === card &&
        (state === "connected" || state === "unverified" || state === "rejected")
    )
  )
  return (
    <div className="flex flex-col gap-6">
      <AccountForm
        key={accountKey(account)}
        id={id}
        account={account}
        keyConfigured={query.data.key_configured}
        unavailable={query.data.unavailable ?? []}
      />
      {(id === "paytr" || id === "iyzico") && connectedCards.length > 1 ? (
        <ul className="overflow-hidden rounded-xl border bg-card [&>li:first-child]:border-t-0">
          <PreferredProviderRow connected={connectedCards} />
        </ul>
      ) : null}
      {id === "ptt" ? (
        <>
          <PttBarcodeCard />
          <PttChecklist />
        </>
      ) : null}
      {carrier ? (
        <>
          <ReturnCodeCard target={id} />
          <CarrierInvoiceCard carrier={id} />
        </>
      ) : null}
    </div>
  )
}
