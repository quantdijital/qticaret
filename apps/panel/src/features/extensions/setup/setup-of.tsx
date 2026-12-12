import { useQuery } from "@tanstack/react-query"
import type { UseQueryResult } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { MailboxesCard } from "@/features/mailboxes/components/mailboxes-card"
import { invoicingProviderOf } from "@/features/settings/api/einvoice"
import type { InvoicingSettings } from "@/features/settings/api/einvoice"
import { sectionQuery } from "@/features/settings/api/sections"
import type { BankTransferSettings, CashOnDeliverySettings } from "@/features/settings/api/sections"
import { AbandonedCartCard } from "@/features/settings/components/abandoned-cart-card"
import { AccountingPackageCard } from "@/features/settings/components/accounting-package-card"
import { AutomationMetricsCard } from "@/features/email-metrics/automation-metrics-card"
import { AutomationsCard } from "@/features/settings/components/automations-card"
import { BankTransferSettingsCards } from "@/features/settings/components/bank-transfer-settings"
import { BulkMessageSettingsCard } from "@/features/settings/components/bulk-message-settings-card"
import { CashOnDeliverySettingsCards } from "@/features/settings/components/cash-on-delivery-settings"
import { EinvoiceProgramCard } from "@/features/settings/components/einvoice-program-card"
import { EmailTrackingCard } from "@/features/email-metrics/email-tracking-card"
import { FeedRulesCard } from "@/features/settings/components/feed-rules-card"
import { GoogleMerchantCard } from "@/features/settings/components/google-merchant-card"
import { InstallmentsCard } from "@/features/settings/components/installments-card"
import { InternationalSalesCard } from "@/features/settings/components/international-sales-card"
import { EinvoiceConnectionCard } from "@/features/settings/components/parasut-card"
import { PaymentLinkSettingsCard } from "@/features/settings/components/payment-link-settings-card"
import { ProductFeedsCard } from "@/features/settings/components/product-feeds-card"
import { SmtpCard } from "@/features/settings/components/smtp-card"
import { errorText } from "@/lib/errors"
import { AccountSetup, isAccountSetup } from "./account-setup"
import { AiSetup, isAiSetup } from "./ai-setup"

/** A section's form once its saved values are in; the error or a placeholder until then. */
function Loaded({ query, children }: { query: UseQueryResult; children: ReactNode }) {
  const { t } = useTranslation()
  if (query.isError) {
    return <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
  }
  return query.data ? children : <LoadingRows rows={4} />
}

function BankTransfer() {
  const query = useQuery(sectionQuery<BankTransferSettings>("bank_transfer"))
  return (
    <Loaded query={query}>
      {query.data ? <BankTransferSettingsCards saved={query.data.values} /> : null}
    </Loaded>
  )
}

function CashOnDelivery() {
  const query = useQuery(sectionQuery<CashOnDeliverySettings>("cash_on_delivery"))
  return (
    <Loaded query={query}>
      {query.data ? <CashOnDeliverySettingsCards saved={query.data.values} /> : null}
    </Loaded>
  )
}

/** Who issues the invoices, when and in which series, with the program's connection under it. */
function Invoicing() {
  const query = useQuery(sectionQuery<InvoicingSettings>("invoicing"))
  const saved = query.data?.values
  return (
    <Loaded query={query}>
      {saved ? (
        <div className="flex flex-col gap-6">
          <EinvoiceProgramCard saved={saved} />
          <EinvoiceConnectionCard provider={invoicingProviderOf(saved.provider)} />
        </div>
      ) : null}
    </Loaded>
  )
}

const stack = (...cards: ReactNode[]) => <div className="flex flex-col gap-6">{cards}</div>

/**
 * The entry's own form, rendered on its page's Kurulum tab: the very
 * cards its settings screen held (same hooks, checks and permissions;
 * no API of its own). None for a plain switch, or a tool whose work is on
 * its own screen (pop-ups, gift cards, moving the shop).
 */
export function setupOf(id: string): ReactNode | null {
  if (isAccountSetup(id)) {
    return <AccountSetup id={id} />
  }
  if (isAiSetup(id)) {
    return <AiSetup id={id} />
  }
  switch (id) {
    case "installments":
      return <InstallmentsCard />
    case "bank_transfer":
      return <BankTransfer />
    case "cash_on_delivery":
      return <CashOnDelivery />
    case "payment_links":
      return <PaymentLinkSettingsCard />
    case "international":
      return <InternationalSalesCard />
    case "birfatura":
    case "parasut":
      return <Invoicing />
    case "accounting_package":
      return <AccountingPackageCard />
    case "google":
      return <GoogleMerchantCard />
    case "product_feeds":
      return stack(<ProductFeedsCard key="feeds" />, <FeedRulesCard key="rules" />)
    case "abandoned_cart":
      return <AbandonedCartCard />
    case "automations":
      return stack(
        <AutomationsCard key="list" />,
        <EmailTrackingCard key="tracking" />,
        <AutomationMetricsCard key="metrics" />
      )
    case "bulk_messages":
      return <BulkMessageSettingsCard />
    case "smtp":
      return <SmtpCard />
    case "mailboxes":
      return <MailboxesCard />
    default:
      return null
  }
}
