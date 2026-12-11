import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { formatCount, formatDate, formatMoney } from "@qticaret/admin-ui/lib/format"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@qticaret/admin-ui/ui/dialog"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import {
  INSET_LINK,
  INSET_ROW,
  InsetGroup,
  InsetItem,
  InsetRow,
} from "@/components/mobile/inset-group"
import type { CustomerDetail } from "@/features/customers/api/customers"
import { legacyOrdersQuery } from "@/features/customers/api/legacy-orders"
import { messageHistoryQuery } from "@/features/customers/api/messages"
import { ConsentCard } from "@/features/customers/components/consent-card"
import { CustomerGroupsCard } from "@/features/customers/components/customer-groups-card"
import { LegacyOrdersCard } from "@/features/customers/components/legacy-orders-card"
import { MessageHistoryCard } from "@/features/customers/components/message-history-card"
import { PrivacyRequestsCard } from "@/features/customers/components/privacy-requests-card"
import { customerOrdersQuery } from "@/features/customers/customer-orders"
import { GIFT_CARDS_FLAG } from "@/features/gift-cards/api/gift-cards"
import { StoreCreditCard } from "@/features/gift-cards/components/store-credit-card"
import { StageBadge } from "@/features/orders/components/stage-badge"
import { useFeature } from "@/features/settings/api/features"

const D = "customers.detail"
const M = "customers.mobile"

/** Their latest orders as rows (number · date, total over its stage), then all of them. */
function Orders({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const query = useQuery(customerOrdersQuery(customerId))
  if (query.isPending) {
    return <Skeleton className="h-40 rounded-xl" />
  }
  const orders = query.data?.orders ?? []
  const count = query.data?.count ?? 0
  return (
    <InsetGroup
      title={t("customers.detail.tabs.orders")}
      end={count > 0 ? formatCount(count) : null}
    >
      {orders.length === 0 ? (
        <InsetItem>
          <div className={INSET_ROW}>
            <InsetRow sub={t(`${D}.noOrders`)} />
          </div>
        </InsetItem>
      ) : null}
      {orders.slice(0, 5).map((order) => (
        <InsetItem key={order.id}>
          <Link to="/orders/$id" params={{ id: order.id }} className={INSET_LINK}>
            <InsetRow
              label={<span className="tabular-nums">#{order.display_id}</span>}
              sub={formatDate(order.created_at)}
              value={
                <span className="flex flex-col items-end gap-1">
                  <span className="font-[550]">
                    {formatMoney(order.total, order.currency_code)}
                  </span>
                  <StageBadge stage={order.stage} />
                </span>
              }
              chevron
            />
          </Link>
        </InsetItem>
      ))}
      {count > orders.slice(0, 5).length ? (
        <InsetItem>
          <Link to="/orders" search={{ customer: customerId }} className={INSET_LINK}>
            <InsetRow
              label={<span className="text-primary-text">{t(`${D}.allOrders`)}</span>}
              chevron
            />
          </Link>
        </InsetItem>
      ) : null}
    </InsetGroup>
  )
}

interface CustomerRecord {
  key: string
  label: string
  count?: number | undefined
  content: ReactNode
}

/**
 * The rest of their records, a row each with its count (the wide screen's
 * tabs): a tap opens the record's own card in a sheet from the bottom.
 */
function MoreRecords({ customer }: { customer: CustomerDetail }) {
  const { t } = useTranslation()
  const storeCredit = useFeature(GIFT_CARDS_FLAG)
  const messages = useQuery(messageHistoryQuery({ customerId: customer.id }))
  const legacy = useQuery(legacyOrdersQuery(customer.id, 0))
  const legacyCount = legacy.data?.count ?? 0
  const [open, setOpen] = useState<string | null>(null)
  const records: CustomerRecord[] = [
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
  const shown = records.find((record) => record.key === open)
  return (
    <>
      <InsetGroup title={t(`${M}.records`)}>
        {records.map((record) => (
          <InsetItem key={record.key}>
            <button
              type="button"
              className={INSET_LINK}
              onClick={() => {
                setOpen(record.key)
              }}
            >
              <InsetRow
                label={record.label}
                value={
                  record.count ? (
                    <span className="text-muted-foreground">{formatCount(record.count)}</span>
                  ) : null
                }
                chevron
              />
            </button>
          </InsetItem>
        ))}
      </InsetGroup>
      <Dialog
        open={shown !== undefined}
        onOpenChange={(next) => {
          if (!next) {
            setOpen(null)
          }
        }}
      >
        <DialogContent size="md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{shown?.label}</DialogTitle>
          </DialogHeader>
          <DialogBody>{shown?.content}</DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** The customer's orders, or the rest of their records, as the phone's grouped rows. */
export function CustomerMobileRecords({
  customer,
  part,
}: {
  customer: CustomerDetail
  part: "orders" | "more"
}) {
  return part === "orders" ? (
    <Orders customerId={customer.id} />
  ) : (
    <MoreRecords customer={customer} />
  )
}
