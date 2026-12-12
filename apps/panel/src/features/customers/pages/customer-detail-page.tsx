import { useQuery } from "@tanstack/react-query"
import { Link, getRouteApi } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { AsyncBody } from "@/components/patterns/async-body"
import { EmptyRow } from "@qticaret/admin-ui/patterns/empty-row"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { PageTabs } from "@qticaret/admin-ui/patterns/page-tabs"
import type { PageTab } from "@qticaret/admin-ui/patterns/page-tabs"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { customerQuery } from "@/features/customers/api/customers"
import type { CustomerDetail } from "@/features/customers/api/customers"
import { messageHistoryQuery } from "@/features/customers/api/messages"
import { customerName } from "@/features/customers/names"
import { GIFT_CARDS_FLAG } from "@/features/gift-cards/api/gift-cards"
import { StoreCreditCard } from "@/features/gift-cards/components/store-credit-card"
import { StageBadge } from "@/features/orders/components/stage-badge"
import { customerOrdersQuery as ordersOf } from "@/features/customers/customer-orders"
import { useFeature } from "@/features/settings/api/features"
import { errorText } from "@/lib/errors"
import { formatDate, formatMoney } from "@qticaret/admin-ui/lib/format"
import { ConsentCard } from "@/features/customers/components/consent-card"
import { CustomerGroupsCard } from "@/features/customers/components/customer-groups-card"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { CustomerMobile } from "@/features/customers/components/customer-mobile"
import { CustomerInfoCard } from "@/features/customers/components/customer-info-card"
import { CustomerStatsCard } from "@/features/customers/components/customer-stats-card"
import { LegacyOrdersCard } from "@/features/customers/components/legacy-orders-card"
import { legacyOrdersQuery } from "@/features/customers/api/legacy-orders"
import { MessageHistoryCard } from "@/features/customers/components/message-history-card"
import { PrivacyRequestsCard } from "@/features/customers/components/privacy-requests-card"

const route = getRouteApi("/_auth/customers/$id")

function OrdersCard({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const query = useQuery(ordersOf(customerId))
  if (query.data?.orders.length === 0) {
    return <EmptyRow text={t("customers.detail.noOrders")} />
  }
  return (
    <SectionCard
      title={t("customers.detail.orders")}
      flush
      action={
        // Every one of them, in the order list filtered to this customer
        <Button asChild variant="outline" size="sm">
          <Link to="/orders" search={{ customer: customerId }}>
            {t("customers.detail.allOrders")}
          </Link>
        </Button>
      }
    >
      <AsyncBody query={query} skeleton={<Skeleton className="mx-5 mb-5 h-40" />}>
        {(data) => (
          <ul className="flex flex-col">
            {data.orders.map((order) => (
              <li key={order.id} className="border-t">
                <Link
                  to="/orders/$id"
                  params={{ id: order.id }}
                  className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-muted/60"
                >
                  {/* On a phone two short stacks (number over date, total over stage), so
                      nothing is squeezed; from sm up one line as before (adr/0094 §8) */}
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
                    <span className="font-medium tabular-nums sm:w-16">#{order.display_id}</span>
                    <span className="text-sm text-muted-foreground sm:flex-1">
                      {formatDate(order.created_at)}
                    </span>
                  </span>
                  <span className="flex flex-col-reverse items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
                    <StageBadge stage={order.stage} />
                    <span className="text-right text-sm font-medium tabular-nums sm:w-28">
                      {formatMoney(order.total, order.currency_code)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </AsyncBody>
    </SectionCard>
  )
}

/** The customer's records, one card a tab; their orders first, the most looked at. */
function CustomerTabs({ customer }: { customer: CustomerDetail }) {
  const { t } = useTranslation()
  const storeCredit = useFeature(GIFT_CARDS_FLAG)
  const orders = useQuery(ordersOf(customer.id))
  const messages = useQuery(messageHistoryQuery({ customerId: customer.id }))
  // The card's own first page: the tab is drawn only when there is an old order
  const legacy = useQuery(legacyOrdersQuery(customer.id, 0))
  const legacyCount = legacy.data?.count ?? 0
  const tabs: PageTab[] = [
    {
      key: "orders",
      label: t("customers.detail.tabs.orders"),
      count: orders.data?.count,
      content: <OrdersCard customerId={customer.id} />,
    },
    ...(legacyCount > 0
      ? [
          {
            key: "legacy",
            label: t("customers.legacy.title"),
            count: legacyCount,
            content: <LegacyOrdersCard customerId={customer.id} />,
          },
        ]
      : []),
    {
      key: "messages",
      label: t("customers.messages.title"),
      count: messages.data?.messages.length,
      content: <MessageHistoryCard customerId={customer.id} />,
    },
    {
      key: "consents",
      label: t("customers.consents.title"),
      content: <ConsentCard customerId={customer.id} />,
    },
    {
      key: "groups",
      label: t("customers.groupsCard.title"),
      content: <CustomerGroupsCard customerId={customer.id} />,
    },
    {
      key: "privacy",
      label: t("customers.privacy.title"),
      content: <PrivacyRequestsCard customerId={customer.id} />,
    },
    // Store credit is for members: a guest cannot sign in to spend it
    ...(storeCredit && customer.has_account
      ? [
          {
            key: "credit",
            label: t("storeCredit.title"),
            content: <StoreCreditCard customerId={customer.id} />,
          },
        ]
      : []),
  ]
  return <PageTabs tabs={tabs} label={t("customers.detail.tabs.label")} />
}

/**
 * One customer (docs/06 "Detay sayfası düzeni"): how to reach and bill
 * them in one card at the top, their numbers under it, then their orders (and, when there are
 * any, those from the shop's previous platform), what they were sent,
 * their message permissions, groups, KVKK requests and store credit, one
 * tab each.
 */
export function CustomerDetailPage() {
  const { t } = useTranslation()
  const { id } = route.useParams()
  const query = useQuery(customerQuery(id))
  const customer = query.data
  // A phone draws its own grouped screen (spec §17); the cards stay for wider ones
  const phone = useIsMobile()
  const back = { to: "/customers", label: t("nav.customers") }

  if (query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("customers.detail.title")} back={back} />
        <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  if (!customer) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("common.loading")} back={back} />
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-60 rounded-xl" />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={customerName(customer) ?? customer.email}
        description={
          customer.created_at
            ? t("customers.detail.since", { date: formatDate(customer.created_at) })
            : undefined
        }
        badge={
          <StatusBadge tone={customer.has_account ? "info" : "neutral"}>
            {t(customer.has_account ? "customers.kind.registered" : "customers.kind.guest")}
          </StatusBadge>
        }
        back={back}
      />
      {phone ? (
        <CustomerMobile customer={customer} />
      ) : (
        <>
          <CustomerInfoCard customer={customer} />
          <CustomerStatsCard customerId={customer.id} />
          <CustomerTabs customer={customer} />
        </>
      )}
    </div>
  )
}
