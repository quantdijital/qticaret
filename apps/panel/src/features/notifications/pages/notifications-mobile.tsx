import { Link } from "@tanstack/react-router"
import type { UseQueryResult } from "@tanstack/react-query"
import { CheckCheck } from "lucide-react"
import { useTranslation } from "react-i18next"
import { formatBucket, formatLongDate } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { INSET_LINK, InsetGroup, InsetItem, InsetRow } from "@/components/mobile/inset-group"
import { useAlertText } from "@/features/notifications/alert-text"
import { ALERTS_PAGE_SIZE } from "@/features/notifications/api"
import type { AdminNotification, AlertPage, AlertState } from "@/features/notifications/api"
import { groupByDay } from "@/features/notifications/day-groups"
import type { DayLabel } from "@/features/notifications/day-groups"
import { errorText } from "@/lib/errors"

const N = "notifications.page"

/** One alert as a row: its glyph, words and time, bold with a dot while unread; a tap opens it. */
function AlertRow({
  notification,
  onOpen,
}: {
  notification: AdminNotification
  onOpen: (notification: AdminNotification) => void
}) {
  const { t } = useTranslation()
  const { title, description, Icon, link } = useAlertText(notification.data ?? {})
  const unread = !notification.read
  const row = (
    <InsetRow
      leading={
        <Icon
          className="size-[22px] shrink-0 self-start mt-3.5 text-muted-foreground"
          strokeWidth={1.6}
          aria-hidden="true"
        />
      }
      label={
        <span className={cn(unread && "font-semibold")}>
          {unread ? <span className="sr-only">{t("notifications.unreadMark")}</span> : null}
          {title}
        </span>
      }
      sub={description}
      value={
        <span className="flex flex-col items-end gap-1.5 self-start text-sm text-muted-foreground">
          {formatBucket(notification.created_at, "hour")}
          {unread ? <span aria-hidden="true" className="size-2 rounded-full bg-primary" /> : null}
        </span>
      }
    />
  )
  return (
    <InsetItem>
      {link ? (
        <Link
          to={link.to}
          search={link.search}
          params={link.params}
          className={INSET_LINK}
          onClick={() => {
            onOpen(notification)
          }}
        >
          {row}
        </Link>
      ) : (
        // Nowhere to go: the tap reads it
        <button
          type="button"
          className={INSET_LINK}
          onClick={() => {
            onOpen(notification)
          }}
        >
          {row}
        </button>
      )}
    </InsetItem>
  )
}

/**
 * Bildirimler on a phone (spec §17): a full screen of alerts under day
 * headers ("Bugün", "Dün", then the date), unread or all as a segment,
 * every row a tap to its record (which reads it); "read all" is the
 * bar's. No swipe: everything is a tap away.
 */
export function NotificationsMobile({
  list,
  state,
  page,
  marking,
  onState,
  onPage,
  onOpen,
  onReadAll,
}: {
  list: UseQueryResult<AlertPage>
  state: AlertState
  page: number
  marking: boolean
  onState: (state: AlertState) => void
  onPage: (page: number) => void
  onOpen: (notification: AdminNotification) => void
  onReadAll: () => void
}) {
  const { t } = useTranslation()
  const rows = list.data?.notifications ?? []
  const unread = list.data?.unread ?? 0
  const dayName = (label: DayLabel) =>
    typeof label === "string" ? t(`notifications.days.${label}`) : formatLongDate(label.date)
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("notifications.title")}
        back={{ to: "/", label: t("mobile.tabs.overview") }}
        action={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("notifications.markAllRead")}
            title={t("notifications.markAllRead")}
            disabled={unread === 0 || marking}
            onClick={onReadAll}
          >
            <CheckCheck className="size-[22px]" />
          </Button>
        }
      />
      <FilterTabs
        label={t(`${N}.views`)}
        value={state}
        onChange={onState}
        tabs={[
          { key: "all", label: t(`${N}.tabs.all`) },
          { key: "unread", label: t(`${N}.tabs.unread`), count: unread },
          { key: "read", label: t(`${N}.tabs.read`) },
        ]}
      />
      {list.isError ? (
        <ErrorState text={errorText(t, list.error)} onRetry={() => void list.refetch()} />
      ) : list.isPending ? (
        <LoadingRows rows={6} />
      ) : rows.length === 0 ? (
        <p className="py-12 text-center text-base text-muted-foreground">
          {state === "all" ? t("notifications.empty") : t(`${N}.noMatch`)}
        </p>
      ) : (
        <div className={cn("flex flex-col gap-[22px]", list.isPlaceholderData && "opacity-60")}>
          {groupByDay(rows).map((group) => (
            <InsetGroup key={group.key} title={dayName(group.label)}>
              {group.items.map((notification) => (
                <AlertRow key={notification.id} notification={notification} onOpen={onOpen} />
              ))}
            </InsetGroup>
          ))}
        </div>
      )}
      {list.data && list.data.count > ALERTS_PAGE_SIZE ? (
        <Pagination
          page={page}
          pageSize={ALERTS_PAGE_SIZE}
          count={list.data.count}
          onPageChange={onPage}
        />
      ) : null}
    </div>
  )
}
