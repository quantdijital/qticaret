import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { formatDate, formatDateTime } from "@qticaret/admin-ui/lib/format"
import { useOpenRow } from "@qticaret/admin-ui/hooks/use-open-row"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { PageColumn, PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { ResultLine, useResult } from "@qticaret/admin-ui/patterns/result-line"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { useMe } from "@/features/auth/api"
import { canSettle, subscriptionQuery } from "@/features/billing/api"
import type { Charge, Reminder, SubscriptionDetail } from "@/features/billing/api"
import { SUBSCRIPTION_TONES, chargeWord, money, periodText } from "@/features/billing/words"
import type { TenantDetail } from "@/features/tenants/api"
import { PlanField } from "@/features/tenants/components/plan-field"
import { canManageShops } from "@/features/tenants/permissions"
import { errorText } from "@/lib/errors"
import { guarded } from "@/lib/undo"
import { ChargeDetail } from "./charge-detail"
import { Facts } from "./facts"
import { GraceField } from "./grace-field"

/**
 * The subscription's terms where they are changed (docs/18 §7 "Yerinde
 * düzenleme"): the plan (owner, operator) and the grace (finance, owner)
 * each change in place with the result line under them; the rest are facts.
 */
function SubscriptionCard({ shop, detail }: { shop: TenantDetail; detail: SubscriptionDetail }) {
  const { t } = useTranslation()
  const me = useMe()
  const done = useResult()
  const sub = detail.subscription
  const show = (result: Parameters<typeof done.show>[0]) => {
    done.show(guarded(t, result))
  }
  return (
    <SectionCard title={t("billing.subscription.title")} className="h-full">
      <div className="flex flex-col divide-y">
        <PlanField shop={shop} editable={canManageShops(me?.role)} onDone={show} />
        {sub ? (
          <GraceField
            tenantId={shop.tenant.id}
            subscription={sub}
            editable={canSettle(me?.role)}
            onDone={show}
          />
        ) : null}
      </div>
      <ResultLine
        className="mt-3"
        result={done.result}
        undoing={done.undoing}
        onUndo={done.undo}
        onClear={done.clear}
      />
      <div className="mt-4 border-t pt-4">
        {sub ? (
          <Facts
            rows={[
              [
                t("billing.subscription.status"),
                <StatusBadge tone={SUBSCRIPTION_TONES[sub.status]}>
                  {t(`billing.subscriptionStatus.${sub.status}`)}
                </StatusBadge>,
              ],
              [
                t("billing.subscription.price"),
                t("billing.subscription.priceEach", {
                  amount: money(sub.price),
                  period: t(`billing.period.${sub.period}`),
                }),
              ],
              [t("billing.subscription.started"), formatDate(sub.started_on)],
              ...(sub.trial_ends_on
                ? [
                    [t("billing.subscription.trialEnds"), formatDate(sub.trial_ends_on)] as [
                      string,
                      string,
                    ],
                  ]
                : []),
              [
                t("billing.subscription.period"),
                periodText(sub.current_period_start, sub.current_period_end),
              ],
              [t("billing.subscription.invoicing"), t(`billing.invoicing.${detail.invoicing}`)],
            ]}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{t("billing.subscription.none")}</p>
        )}
      </div>
    </SectionCard>
  )
}

/** The charges, newest first; a row opens in place (`?charge=`) with its facts and actions. */
function ChargesCard({ tenantId, detail }: { tenantId: string; detail: SubscriptionDetail }) {
  const { t } = useTranslation()
  const [open, setOpen] = useOpenRow("charge")
  const done = useResult()
  const columns: Column<Charge>[] = [
    {
      key: "period",
      header: t("billing.charge.period"),
      cell: (row) => (
        <span className="font-medium">{periodText(row.period_start, row.period_end)}</span>
      ),
    },
    {
      key: "due",
      header: t("billing.charge.due"),
      // Narrow cards keep the toggle in view; the open row says the day too
      className: "hidden xl:table-cell",
      cell: (row) => formatDate(row.due_on),
    },
    {
      key: "amount",
      header: t("billing.charge.amount"),
      align: "right",
      cell: (row) => money(row.amount, row.currency_code),
    },
    {
      key: "status",
      header: t("billing.charge.status"),
      cell: (row) => {
        const word = chargeWord(t, row)
        return <StatusBadge tone={word.tone}>{word.label}</StatusBadge>
      },
    },
  ]
  return (
    <SectionCard
      title={t("billing.charges.title")}
      description={t("billing.charges.text")}
      flush
      className="h-full"
    >
      <DataTable
        columns={columns}
        rows={detail.charges}
        rowKey={(row) => row.id}
        expansion={{
          open,
          onOpenChange: setOpen,
          rowLabel: (row) => periodText(row.period_start, row.period_end),
          render: (row) => (
            <ChargeDetail
              key={row.id}
              tenantId={tenantId}
              charge={row}
              today={detail.today}
              onDone={(text) => {
                done.show({ text })
              }}
            />
          ),
        }}
        empty={t("billing.charges.empty")}
      />
      <ResultLine
        className="px-5 pb-4"
        result={done.result}
        onUndo={done.undo}
        onClear={done.clear}
      />
    </SectionCard>
  )
}

/** The reminders sent: kind, how it went, when; never to whom. */
function RemindersCard({ detail }: { detail: SubscriptionDetail }) {
  const { t } = useTranslation()
  const byCharge = new Map(detail.charges.map((charge) => [charge.id, charge]))
  const columns: Column<Reminder>[] = [
    {
      key: "kind",
      header: t("billing.reminders.kind"),
      cell: (row) => t(`billing.reminderKind.${row.kind}`),
    },
    {
      key: "charge",
      header: t("billing.reminders.charge"),
      className: "hidden md:table-cell",
      cell: (row) => {
        const charge = byCharge.get(row.charge_id)
        return charge ? formatDate(charge.due_on) : "—"
      },
    },
    {
      key: "outcome",
      header: t("billing.reminders.outcome"),
      cell: (row) =>
        row.outcome === "sent" || !row.error_code
          ? t(`billing.reminderOutcome.${row.outcome}`)
          : `${t(`billing.reminderOutcome.${row.outcome}`)} · ${t(`billing.reminderError.${row.error_code.replace("billing.", "")}`, { defaultValue: row.error_code })}`,
    },
    {
      key: "at",
      header: t("billing.reminders.at"),
      cell: (row) => formatDateTime(row.sent_at ?? row.created_at),
    },
  ]
  return (
    <SectionCard
      title={t("billing.reminders.title")}
      description={t("billing.reminders.text")}
      flush
    >
      <DataTable
        columns={columns}
        rows={detail.reminders}
        rowKey={(row) => row.id}
        empty={t("billing.reminders.empty")}
      />
    </SectionCard>
  )
}

/**
 * A shop's "Abonelik" tab (adr/0061 §7, Ek C16; docs/18 §7), every role's:
 * its charges on the left, opening in place, and the subscription on the
 * right (equal height) with its plan and grace changed where they are
 * read; the reminders sent below. No dialog but the step-up.
 */
export function SubscriptionTab({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const query = useQuery(subscriptionQuery(shop.tenant.id))
  if (query.isError) {
    return <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
  }
  const detail = query.data
  if (!detail) {
    return <Skeleton className="h-64 rounded-lg" />
  }
  return (
    <div className="flex flex-col gap-4">
      <PageGrid>
        <PageColumn span={8}>
          <ChargesCard tenantId={shop.tenant.id} detail={detail} />
        </PageColumn>
        <PageColumn span={4}>
          <SubscriptionCard shop={shop} detail={detail} />
        </PageColumn>
      </PageGrid>
      <RemindersCard detail={detail} />
    </div>
  )
}
