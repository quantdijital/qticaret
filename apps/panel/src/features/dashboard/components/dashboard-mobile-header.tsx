import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { formatLongDate } from "@qticaret/admin-ui/lib/format"
import { AssistantButton } from "@/features/assistant/assistant-button"
import { PERIODS } from "@/features/dashboard/period"
import type { PeriodKey } from "@/features/dashboard/period"
import { NotificationBell } from "@/features/notifications/notification-bell"

/**
 * Özet's corner on a phone (spec §4): the assistant's one sparkle and the
 * bell. The account is under "Daha fazla"; the shop is the bar's own mark.
 */
function OverviewActions() {
  return (
    <>
      <AssistantButton />
      <NotificationBell />
    </>
  )
}

/**
 * Özet's header on a phone (spec §4, prototype 01): its title in the bar
 * beside the shop's mark, the day as its live line, the period every
 * number follows as a full-width segment under it. Adding a product is
 * Ürünler's "+".
 */
export function DashboardMobileHeader({
  period,
  onPeriodChange,
}: {
  period: PeriodKey
  onPeriodChange: (period: PeriodKey) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("mobile.overview.title")}
        meta={formatLongDate(new Date())}
        action={<OverviewActions />}
      />
      {/* A segmented control the screen's width (prototype 01): a grey track, the chosen one lifted */}
      <div
        role="radiogroup"
        aria-label={t("mobile.overview.period")}
        className="grid grid-cols-4 gap-0.5 rounded-xl bg-muted p-0.5"
      >
        {PERIODS.map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={key === period}
            onClick={() => {
              onPeriodChange(key)
            }}
            className="h-8 rounded-lg text-[15px] text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring aria-checked:bg-card aria-checked:font-medium aria-checked:text-foreground aria-checked:shadow-sm"
          >
            {t(`period.${key}`)}
          </button>
        ))}
      </div>
    </div>
  )
}
