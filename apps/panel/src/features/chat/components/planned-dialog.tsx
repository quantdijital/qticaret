import { useQuery } from "@tanstack/react-query"
import { CalendarClock } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { DetailDialog } from "@qticaret/admin-ui/patterns/detail-dialog"
import { EmptyState, ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { isUpcoming, plannedQuery } from "../api/planned"
import type { PlannedAction } from "../api/types"
import { PlannedRow } from "./planned-row"

function Section({
  label,
  items,
  onLeave,
}: {
  label: string
  items: PlannedAction[]
  onLeave: () => void
}) {
  if (items.length === 0) {
    return null
  }
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</h3>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <PlannedRow key={item.action_id} item={item} onLeave={onLeave} />
        ))}
      </ul>
    </section>
  )
}

/**
 * "Planlananlar" (adr/0093 Ek "Planlı eylemler"): the planned actions
 * still ahead, then those settled in the last week. One's own; the whole
 * shop's for an owner or an admin, who see who approved each. The route
 * answers one list (50 at most), so there are no pages.
 */
export function PlannedDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const list = useQuery({ ...plannedQuery(), enabled: open })
  const leave = () => {
    onOpenChange(false)
  }
  const items = list.data?.actions ?? []
  return (
    <DetailDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("ai.chat.planned.title")}
      description={t(
        list.data?.scope === "all" ? "ai.chat.planned.textAll" : "ai.chat.planned.textOwn"
      )}
      size="lg"
      pane
      onOpenAutoFocus={(event) => {
        // Never on a row's "Şimdi uygula" (an Enter by mistake): on the close button
        const close = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(
          '[data-slot="dialog-close"]'
        )
        if (close) {
          event.preventDefault()
          close.focus()
        }
      }}
    >
      <DialogBody list>
        {list.isPending ? (
          <div role="status" aria-label={t("ai.chat.planned.loading")}>
            <LoadingRows rows={3} />
          </div>
        ) : list.isError ? (
          <ErrorState
            text={t("ai.chat.planned.error")}
            onRetry={() => {
              void list.refetch()
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState text={t("ai.chat.planned.empty")} />
        ) : (
          <div className="flex flex-col gap-4">
            <Section
              label={t("ai.chat.planned.upcoming")}
              items={items.filter(isUpcoming)}
              onLeave={leave}
            />
            <Section
              label={t("ai.chat.planned.recent")}
              items={items.filter((item) => !isUpcoming(item))}
              onLeave={leave}
            />
          </div>
        )}
      </DialogBody>
    </DetailDialog>
  )
}

/**
 * The header's way to "Planlananlar": shown when the person has a planned
 * action (ahead or settled this week), and always to an owner or an admin,
 * who see the shop's. A phone shows the icon alone.
 */
export function PlannedButton({ compact }: { compact: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const list = useQuery(plannedQuery())
  const data = list.data
  if (!data || (data.scope === "own" && data.actions.length === 0)) {
    return null
  }
  const ahead = data.actions.filter(isUpcoming).length
  const label =
    ahead > 0 ? t("ai.chat.planned.buttonCount", { count: ahead }) : t("ai.chat.planned.title")
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={compact ? "icon-sm" : "sm"}
        aria-label={compact ? label : undefined}
        title={compact ? label : undefined}
        className={compact ? "text-muted-foreground" : undefined}
        onClick={() => {
          setOpen(true)
        }}
      >
        <CalendarClock aria-hidden="true" />
        {compact ? null : (
          <>
            {t("ai.chat.planned.title")}
            {ahead > 0 ? (
              <span
                aria-hidden="true"
                className="tabular rounded-full bg-info-soft px-1.5 text-xs leading-5 text-info-text"
              >
                {ahead}
              </span>
            ) : null}
          </>
        )}
      </Button>
      <PlannedDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
