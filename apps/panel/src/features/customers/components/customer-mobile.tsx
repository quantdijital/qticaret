import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { formatPhone } from "@qticaret/admin-ui/lib/format"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import {
  INSET_LINK,
  INSET_ROW,
  InsetGroup,
  InsetItem,
  InsetRow,
} from "@/components/mobile/inset-group"
import { useCan } from "@/features/auth/api/staff"
import { customerNoteQuery } from "@/features/customers/api/customer-edit"
import {
  billingProfileQuery,
  customerStatsQuery,
  useRevealTaxId,
} from "@/features/customers/api/customers"
import type { CustomerDetail } from "@/features/customers/api/customers"
import { CustomerAddressDialog } from "@/features/customers/components/customer-address-dialog"
import { CustomerDialog } from "@/features/customers/components/customer-dialog"
import { CustomerMobileRecords } from "@/features/customers/components/customer-mobile-records"
import { figureText } from "@/features/customers/figures"
import { errorText } from "@/lib/errors"

const D = "customers.detail"
const M = "customers.mobile"

type Address = CustomerDetail["addresses"][number]

// The brand's verb at a row's end: what a tap does ("Ara", "Yaz")
const VERB = "shrink-0 text-base font-medium text-primary-text"

/**
 * The customer's numbers as the screen's summary (spec §7): what they
 * spent, large, and one muted line of the rest.
 */
function Summary({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const query = useQuery(customerStatsQuery([customerId]))
  const stats = query.data?.stats[0]
  if (query.isError) {
    return null
  }
  if (!stats || !query.data) {
    return <Skeleton className="h-16 rounded-xl" />
  }
  const currency = query.data.currency_code
  const line = [
    t(`${M}.orders`, { count: stats.orders, formatted: figureText(stats, "orders", currency) }),
    stats.orders > 0 ? t(`${M}.average`, { value: figureText(stats, "average", currency) }) : null,
    stats.last_order_at
      ? t(`${M}.lastOrder`, { date: figureText(stats, "lastOrder", currency) })
      : null,
  ].filter(Boolean)
  return (
    <section aria-label={t("customers.stats.title")} className="flex flex-col gap-1 px-1">
      <span className="text-[13px] font-medium text-muted-foreground">
        {t("customers.stats.spent")}
      </span>
      <span className="text-[32px] leading-[38px] font-[650] tracking-[-0.02em] tabular-nums">
        {figureText(stats, "spent", currency)}
      </span>
      <span className="text-sm text-muted-foreground">{line.join(" · ")}</span>
    </section>
  )
}

/** How to reach them: a tap calls or writes; the company and the shop's note under. */
function Contact({ customer, onEdit }: { customer: CustomerDetail; onEdit?: () => void }) {
  const { t } = useTranslation()
  const note = useQuery(customerNoteQuery(customer.id))
  return (
    <InsetGroup title={t(`${D}.contact`)}>
      {customer.phone ? (
        <InsetItem>
          <a href={`tel:${customer.phone}`} className={INSET_LINK}>
            <InsetRow label={t(`${M}.phone`)} sub={formatPhone(customer.phone)}>
              <span className={VERB}>{t(`${M}.call`)}</span>
            </InsetRow>
          </a>
        </InsetItem>
      ) : null}
      <InsetItem>
        <a href={`mailto:${customer.email}`} className={INSET_LINK}>
          <InsetRow label={t(`${M}.email`)} sub={customer.email}>
            <span className={VERB}>{t(`${M}.write`)}</span>
          </InsetRow>
        </a>
      </InsetItem>
      {customer.company_name ? (
        <InsetItem>
          <div className={INSET_ROW}>
            <InsetRow label={t(`${M}.company`)} sub={customer.company_name} />
          </div>
        </InsetItem>
      ) : null}
      {note.data?.body ? (
        <InsetItem>
          <div className={INSET_ROW}>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 border-b py-3 pr-4 group-last/item:border-b-0">
              <span>{t(`${M}.note`)}</span>
              <span className="text-sm whitespace-pre-line text-muted-foreground">
                {note.data.body}
              </span>
            </span>
          </div>
        </InsetItem>
      ) : null}
      {onEdit ? (
        <InsetItem>
          <button type="button" className={INSET_LINK} onClick={onEdit}>
            <InsetRow label={<span className="text-primary-text">{t(`${M}.edit`)}</span>} />
          </button>
        </InsetItem>
      ) : null}
    </InsetGroup>
  )
}

const addressLine = (address: Address) =>
  [
    [address.address_1, address.address_2].filter(Boolean).join(" "),
    [address.city, address.province].filter(Boolean).join(" / "),
  ]
    .filter(Boolean)
    .join(", ")

/** Their saved addresses, each its own way in; a new one at the end. */
function Addresses({
  customer,
  onOpen,
}: {
  customer: CustomerDetail
  onOpen?: (address: Address | null) => void
}) {
  const { t } = useTranslation()
  const addresses = customer.addresses
  return (
    <InsetGroup title={t(`${D}.addresses`)}>
      {addresses.length === 0 && !onOpen ? (
        <InsetItem>
          <div className={INSET_ROW}>
            <InsetRow sub={t(`${D}.noAddresses`)} />
          </div>
        </InsetItem>
      ) : null}
      {addresses.map((address) => {
        const row = (
          <InsetRow
            label={address.address_name ?? address.city ?? addressLine(address)}
            sub={addressLine(address)}
            chevron={Boolean(onOpen)}
          />
        )
        return (
          <InsetItem key={address.id}>
            {onOpen ? (
              <button
                type="button"
                className={INSET_LINK}
                onClick={() => {
                  onOpen(address)
                }}
              >
                {row}
              </button>
            ) : (
              <div className={INSET_ROW}>{row}</div>
            )}
          </InsetItem>
        )
      })}
      {onOpen ? (
        <InsetItem>
          <button
            type="button"
            className={INSET_LINK}
            onClick={() => {
              onOpen(null)
            }}
          >
            <InsetRow
              label={<span className="text-primary-text">{t("customers.addressForm.add")}</span>}
            />
          </button>
        </InsetItem>
      ) : null}
    </InsetGroup>
  )
}

/** The invoice's name and the tax number, masked until a permitted role reveals it. */
function Billing({ customerId }: { customerId: string }) {
  const { t } = useTranslation()
  const query = useQuery(billingProfileQuery(customerId))
  const profile = query.data?.billing_profile
  const mayReveal = useCan("taxId")
  const reveal = useRevealTaxId(customerId)
  if (query.isPending) {
    return <Skeleton className="h-13 rounded-xl" />
  }
  return (
    <InsetGroup title={t(`${D}.billing`)}>
      <InsetItem>
        <div className={INSET_ROW}>
          {profile ? (
            <InsetRow
              label={profile.legal_name}
              sub={[
                t(`customers.billing.${profile.type}`),
                `${profile.tax_id_kind.toUpperCase()} ${reveal.data?.tax_id ?? profile.tax_id_masked}`,
                profile.tax_office
                  ? t("customers.billing.taxOffice", { office: profile.tax_office })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              {mayReveal ? (
                <button
                  type="button"
                  className={`${VERB} -my-2 min-h-11 px-1`}
                  disabled={reveal.isPending}
                  onClick={() => {
                    if (reveal.data) {
                      reveal.reset()
                    } else {
                      reveal.mutate(undefined, {
                        onError: (failure) => toast.error(errorText(t, failure)),
                      })
                    }
                  }}
                >
                  {t(reveal.data ? "customers.billing.hide" : "customers.billing.reveal")}
                </button>
              ) : null}
            </InsetRow>
          ) : (
            <InsetRow sub={t(`${D}.noBilling`)} />
          )}
        </div>
      </InsetItem>
    </InsetGroup>
  )
}

/**
 * One customer on a phone (spec §7, §17 "Müşteri detayı"): what they spent
 * as the summary, then grouped sections (contact with a tap to call or
 * write, addresses, billing, their orders as rows, the rest of their
 * records each a row that opens a sheet). The page's header (name, kind,
 * since when) is the bar's; the wide screen's cards stay as they are.
 */
export function CustomerMobile({ customer }: { customer: CustomerDetail }) {
  const mayEdit = useCan("customers")
  const [editing, setEditing] = useState(false)
  const [address, setAddress] = useState<{ open: boolean; address: Address | null }>({
    open: false,
    address: null,
  })
  return (
    <div className="flex flex-col gap-[22px]">
      <Summary customerId={customer.id} />
      <Contact
        customer={customer}
        {...(mayEdit
          ? {
              onEdit: () => {
                setEditing(true)
              },
            }
          : {})}
      />
      <CustomerMobileRecords customer={customer} part="orders" />
      <Addresses
        customer={customer}
        {...(mayEdit
          ? {
              onOpen: (picked: Address | null) => {
                setAddress({ open: true, address: picked })
              },
            }
          : {})}
      />
      <Billing customerId={customer.id} />
      <CustomerMobileRecords customer={customer} part="more" />
      {mayEdit ? (
        <>
          <CustomerDialog customer={customer} open={editing} onOpenChange={setEditing} />
          <CustomerAddressDialog
            customer={customer}
            address={address.address}
            open={address.open}
            onOpenChange={(open) => {
              setAddress((current) => ({ ...current, open }))
            }}
          />
        </>
      ) : null}
    </div>
  )
}
