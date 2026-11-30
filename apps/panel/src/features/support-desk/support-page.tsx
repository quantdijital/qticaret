import { useQuery } from "@tanstack/react-query"
import { getRouteApi, useNavigate } from "@tanstack/react-router"
import { LifeBuoy, Plus, Unplug } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { errorText } from "@/lib/errors"
import { STATE_TONE, numberOf, supportListQuery } from "./api"
import type { SupportSummary } from "./api"
import { NewRequestDialog } from "./new-request-dialog"
import { ThreadDialog } from "./thread-dialog"

const S = "supportDesk"
const route = getRouteApi("/_auth/settings/support")

function useColumns(): Column<SupportSummary>[] {
  const { t } = useTranslation()
  return [
    {
      key: "subject",
      header: t(`${S}.columns.subject`),
      fill: true,
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-muted-foreground tabular-nums">{numberOf(row)}</span>
          <span className={row.unread > 0 ? "truncate font-semibold" : "truncate"}>
            {row.subject}
          </span>
          {row.unread > 0 ? (
            <span
              className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-medium text-primary-foreground tabular-nums"
              aria-label={t(`${S}.unread`, { count: row.unread })}
            >
              {row.unread}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "category",
      header: t(`${S}.columns.category`),
      className: "hidden md:table-cell",
      cell: (row) => t(`${S}.categories.${row.category}`),
    },
    {
      key: "state",
      header: t(`${S}.columns.state`),
      cell: (row) => (
        <StatusBadge tone={STATE_TONE[row.state]}>{t(`${S}.states.${row.state}`)}</StatusBadge>
      ),
    },
    {
      key: "last",
      header: t(`${S}.columns.last`),
      align: "right",
      className: "hidden lg:table-cell",
      cell: (row) => (
        <span className="whitespace-nowrap text-muted-foreground tabular-nums">
          {formatDateTime(row.last_message_at)}
        </span>
      ),
    },
  ]
}

/** No desk: the shop is not one the platform runs (the owner's own development shop). */
function Unmanaged() {
  const { t } = useTranslation()
  return (
    <section className="flex flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center shadow-card">
      <Unplug className="size-8 text-muted-foreground" aria-hidden="true" />
      <h2 className="text-base font-semibold">{t(`${S}.unmanaged.title`)}</h2>
      <p className="max-w-prose text-sm text-muted-foreground">{t(`${S}.unmanaged.text`)}</p>
    </section>
  )
}

/**
 * Settings › Destek (adr/0061 Ek "Destek talepleri"), the owner's: the
 * shop's requests to the platform, newest activity first, each opened in
 * the standard dialog (`?request=` opens one, as the bell's link does).
 * The platform out of reach says so and offers a retry; a shop the
 * platform does not run says it has no desk.
 */
export function SupportDeskPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { request: openId } = route.useSearch()
  const list = useQuery(supportListQuery())
  const columns = useColumns()
  const [creating, setCreating] = useState(false)
  const connection = list.data?.connection
  const show = (id: string | undefined) => {
    void navigate({
      to: "/settings/support",
      search: id ? { request: id } : {},
      replace: true,
    })
  }
  const newButton = (
    <Button
      onClick={() => {
        setCreating(true)
      }}
    >
      <Plus />
      {t(`${S}.newRequest`)}
    </Button>
  )
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t(`${S}.title`)}
        description={t(`${S}.description`)}
        action={connection === "ok" ? newButton : undefined}
      />
      {list.isError || connection === "unavailable" ? (
        <section className="rounded-lg border bg-card p-5 shadow-card">
          <ErrorState
            text={list.isError ? errorText(t, list.error) : t(`${S}.unavailable`)}
            onRetry={() => void list.refetch()}
          />
        </section>
      ) : connection === "unmanaged" ? (
        <Unmanaged />
      ) : (
        <section className="overflow-hidden rounded-lg border bg-card shadow-card">
          <DataTable
            columns={columns}
            rows={list.data?.requests}
            rowKey={(row) => row.id}
            loading={list.isPending}
            onRowClick={(row) => {
              show(row.id)
            }}
            empty={
              <div className="flex flex-col items-center gap-3 text-center">
                <LifeBuoy className="size-8 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">{t(`${S}.empty`)}</p>
                {newButton}
              </div>
            }
          />
        </section>
      )}
      <p className="text-xs text-muted-foreground">{t(`${S}.footnote`)}</p>
      <NewRequestDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(request) => {
          show(request.id)
        }}
      />
      <ThreadDialog
        id={connection === "ok" ? (openId ?? null) : null}
        onClose={() => {
          show(undefined)
        }}
      />
    </div>
  )
}
