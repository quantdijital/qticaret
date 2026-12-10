import { useQuery } from "@tanstack/react-query"
import { getRouteApi, useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ResultLine, useResult } from "@qticaret/admin-ui/patterns/result-line"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { ShopOperation } from "@/features/provisioning/components/shop-operation"
import { tenantQuery } from "@/features/tenants/api"
import { AttentionNote } from "@/features/tenants/components/attention-note"
import { DangerMenu } from "@/features/tenants/components/danger-menu"
import { ReopenAction } from "@/features/tenants/components/reopen-action"
import { ShopNo } from "@/features/tenants/components/shop-no"
import { ShopTabs } from "@/features/tenants/components/shop-tabs"
import { StatusActions } from "@/features/tenants/components/status-actions"
import { StatusMoveStrip } from "@/features/tenants/components/status-move-strip"
import { StatusPanel } from "@/features/tenants/components/status-panel"
import { SupportAccess } from "@/features/tenants/components/support-access"
import { TenantStatusBadge } from "@/features/tenants/components/tenant-status"
import type { StatusMove } from "@/features/tenants/mutations"
import { partOf } from "@/features/tenants/parts"
import { errorText } from "@/lib/errors"
import { rememberShop } from "@/lib/recent-shops"

const route = getRouteApi("/_app/tenants/$id")

/** An old tab's link (`?part=usage`) put on the tab that holds its card now, in place. */
function usePartRedirect(id: string) {
  const search = route.useSearch()
  const navigate = useNavigate()
  const asked = search.part
  const now = partOf(asked)
  useEffect(() => {
    if (asked && now && now !== asked) {
      void navigate({
        to: "/tenants/$id",
        params: { id },
        search: { part: now },
        replace: true,
        resetScroll: false,
      })
    }
  }, [asked, now, id, navigate])
}

/**
 * One shop (docs/06 "Mağaza sayfası", docs/18 §10; stage two): its name,
 * status, Mağaza No and address with the actions on top, the risky ones
 * in one "Tehlikeli işlemler" menu; the run under way under it, on every
 * tab; then the status panel that says in one look whether the shop is
 * fine (each row a link to its tab), and six tabs. Every role reads it
 * (the read is recorded); the changes follow the role. A suspension or
 * its end is asked in a strip under the header, and its result stays in a
 * line there with its undo (docs/18 §7). The shop joins the palette's
 * "Son bakılanlar".
 */
export function TenantPage() {
  const { t } = useTranslation()
  const { id } = route.useParams()
  const query = useQuery(tenantQuery(id))
  usePartRedirect(id)
  const shop = query.data
  const [move, setMove] = useState<StatusMove | null>(null)
  const done = useResult()
  const primaryHost = shop?.domains.find((domain) => domain.is_primary)?.hostname
  useEffect(() => {
    if (shop) {
      rememberShop({
        id: shop.tenant.id,
        name: shop.tenant.name,
        shop_no: shop.tenant.shop_no,
        address: primaryHost ?? shop.tenant.slug,
      })
    }
  }, [shop, primaryHost])
  const back = { to: "/tenants", label: t("nav.shops") }
  if (query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("tenants.detail.title")} back={back} />
        <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  if (!shop) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("common.loading")} back={back} />
        <Skeleton className="h-48 rounded-lg" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    )
  }
  const primary = shop.domains.find((domain) => domain.is_primary)?.hostname ?? shop.tenant.slug
  return (
    <div className="flex flex-col gap-[var(--grid-gap)]">
      <div className="flex flex-col gap-3">
        <PageHeader
          title={shop.tenant.name}
          badge={<TenantStatusBadge status={shop.tenant.status} />}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <ShopNo shopNo={shop.tenant.shop_no} className="mr-1 text-sm" />
              <SupportAccess tenantId={shop.tenant.id} status={shop.tenant.status} />
              <StatusActions
                status={shop.tenant.status}
                onResume={() => {
                  setMove("resume")
                }}
              />
              <ReopenAction shop={shop} />
              <DangerMenu
                shop={shop}
                onSuspend={() => {
                  setMove("suspend")
                }}
              />
            </div>
          }
          description={
            shop.tenant.panel_hostname
              ? t("tenants.detail.linePanel", {
                  address: primary,
                  panel: shop.tenant.panel_hostname,
                  date: formatDate(shop.tenant.created_at),
                })
              : t("tenants.detail.line", {
                  address: primary,
                  date: formatDate(shop.tenant.created_at),
                })
          }
          back={back}
        />
        {move ? (
          <StatusMoveStrip
            tenantId={shop.tenant.id}
            name={shop.tenant.name}
            move={move}
            onClose={() => {
              setMove(null)
            }}
            onDone={done.show}
          />
        ) : null}
        <ResultLine
          result={done.result}
          undoing={done.undoing}
          onUndo={done.undo}
          onClear={done.clear}
        />
        <ShopOperation tenantId={shop.tenant.id} />
      </div>
      <AttentionNote shop={shop} />
      <StatusPanel shop={shop} />
      <ShopTabs shop={shop} />
    </div>
  )
}
