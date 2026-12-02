import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { PageColumn, PageGrid } from "@qticaret/admin-ui/patterns/page-grid"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { useMe } from "@/features/auth/api"
import { subscriptionQuery } from "@/features/billing/api"
import { usageHealthQuery } from "@/features/monitoring/api"
import { useShopRuns } from "@/features/provisioning/api"
import { RestoreGuide } from "@/features/provisioning/components/restore-guide"
import { clockText } from "@/features/provisioning/words"
import type { TenantDetail } from "@/features/tenants/api"
import { canManageShops } from "@/features/tenants/permissions"
import { operationalRows } from "@/features/tenants/standing"
import { accountRows } from "@/features/tenants/standing-account"
import { STANDING_DOT as DOT, concernsOf } from "@/features/tenants/standing-row"
import { shopSummaryQuery } from "@/features/tenants/summary"
import { StandingList } from "./standing-list"

/** The panel's verdict: one sentence and its dot, then what was looked at or what needs a look. */
function Verdict({
  concerns,
  checkedAt,
}: {
  concerns: { key: string; label: string; tone: string }[]
  checkedAt: Date
}) {
  const { t } = useTranslation()
  const tone = concerns[0]?.tone === "danger" ? "danger" : concerns.length ? "warning" : "success"
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs font-medium text-muted-foreground">{t("standing.title")}</span>
      <h2 className="flex items-center gap-2 text-[15px] leading-6 font-semibold">
        <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", DOT[tone])} />
        {concerns.length === 0
          ? t("standing.calm")
          : t("standing.concerns", { count: concerns.length })}
      </h2>
      <p className="text-[13px] leading-5 text-muted-foreground">
        {concerns.length === 0
          ? t("standing.calmText", { time: clockText(checkedAt.toISOString()) })
          : concerns.map((each) => each.label).join(" · ")}
      </p>
    </div>
  )
}

/**
 * What the shop's page opens with (stage two, docs/18 §10): is this shop
 * fine, in one look. On the left its running (health, the run under way
 * or the last one, version, backup, setup checklist; a closed shop's
 * closing first), on the right its account (plan, payment, support,
 * support access) and its company in two lines. A verdict over both: "Her
 * şey yolunda" or how many things need a look, named. Every row links to
 * its tab. Runs only for who reads them (owner, operator).
 */
export function StatusPanel({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const me = useMe()
  const id = shop.tenant.id
  const readsRuns = canManageShops(me?.role)
  const usage = useQuery(usageHealthQuery(id))
  const runs = useShopRuns(id, readsRuns)
  const billing = useQuery(subscriptionQuery(id))
  const summary = useQuery(shopSummaryQuery(id))
  const now = new Date()
  const left = operationalRows(t, {
    shop,
    usage: usage.data,
    runs: readsRuns ? runs.data : null,
    now,
  })
  const right = accountRows(t, { shop, billing: billing.data, summary: summary.data, now })
  const concerns = concernsOf([...left, ...right])
  const company = shop.company
  const facts: [string, string][] = [
    [
      t("standing.company"),
      [company?.legal_name, company?.tax_number ?? company?.tckn_masked]
        .filter(Boolean)
        .join(" · ") || t("standing.companyMissing"),
    ],
    [
      t("standing.opened"),
      `${formatDate(shop.tenant.created_at)} · ${shop.tenant.created_by ?? t("activity.system")}`,
    ],
  ]
  return (
    <PageGrid from="lg">
      <PageColumn span={7}>
        <section
          aria-label={t("standing.title")}
          className="flex min-w-0 flex-col rounded-lg border bg-card text-card-foreground shadow-card"
        >
          <header className="border-b px-5 pt-4 pb-3.5">
            <Verdict
              concerns={concerns}
              checkedAt={new Date(usage.dataUpdatedAt || now.getTime())}
            />
          </header>
          <div className="flex flex-1 flex-col px-5">
            <StandingList shopId={id} rows={left} />
          </div>
          {shop.tenant.status === "closed" ? (
            <div className="border-t px-5 py-3">
              <RestoreGuide />
            </div>
          ) : null}
        </section>
      </PageColumn>
      <PageColumn span={5}>
        <SectionCard title={t("standing.account")}>
          <div className="flex flex-1 flex-col justify-between gap-3">
            <StandingList shopId={id} rows={right} />
            <dl className="-mx-5 flex flex-col gap-1.5 border-t px-5 pt-3 text-[13px] leading-5">
              {facts.map(([label, value]) => (
                <div key={label} className="flex min-w-0 flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 wrap-break-word">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </SectionCard>
      </PageColumn>
    </PageGrid>
  )
}
