import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import {
  hourText,
  mySummaryEmailQuery,
  useSaveMySummaryEmail,
} from "@/features/settings/api/summary-email"
import { SummarySampleButton } from "@/features/settings/components/summary-sample-button"
import { errorText } from "@/lib/errors"

const S = "settings.notifications.summary"
const LOCALES = ["tr", "en"] as const

/**
 * Settings > Security > My account: one's own summary e-mail (Özet
 * e-postası), on or off and in which language, and when the shop sends
 * it. Owners get it unless they turn it off; anyone else turns it on.
 */
export function MySummaryEmailCard({ className }: { className?: string }) {
  const { t } = useTranslation()
  const mine = useQuery(mySummaryEmailQuery())
  const save = useSaveMySummaryEmail()
  const data = mine.data
  const saveWith = (body: { subscribed?: boolean; locale?: "tr" | "en" }) => {
    save.mutate(body, {
      onSuccess: () => toast.success(t(`${S}.mineSaved`)),
      onError: (failure) => toast.error(errorText(t, failure)),
    })
  }
  const schedule = data
    ? data.shop.mode === "off"
      ? t(`${S}.shopOff`)
      : t(`${S}.shopOn`, {
          mode: t(`${S}.modes.${data.shop.mode}`),
          hour: hourText(data.shop.hour),
        })
    : ""
  return (
    <SectionCard
      className={className}
      title={t(`${S}.mineTitle`)}
      description={t(`${S}.mineDescription`)}
    >
      {!data ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <label htmlFor="my-summary" className="text-sm font-medium">
                {t(`${S}.mineSwitch`)}
              </label>
              <span id="my-summary-hint" className="text-[13px] text-muted-foreground">
                {schedule}
              </span>
            </div>
            <Switch
              id="my-summary"
              aria-describedby="my-summary-hint"
              checked={data.summary.subscribed}
              disabled={save.isPending}
              onCheckedChange={(checked) => {
                saveWith({ subscribed: checked })
              }}
            />
          </div>
          <div className="flex items-start justify-between gap-4">
            <span id="my-summary-locale" className="text-sm font-medium">
              {t(`${S}.locale`)}
            </span>
            <Select
              value={data.summary.locale}
              disabled={save.isPending}
              onValueChange={(next) => {
                saveWith({ locale: next as "tr" | "en" })
              }}
            >
              <SelectTrigger aria-labelledby="my-summary-locale" className="w-40 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOCALES.map((locale) => (
                  <SelectItem key={locale} value={locale}>
                    {t(`${S}.locales.${locale}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex justify-end">
            <SummarySampleButton kind={data.shop.mode === "weekly" ? "weekly" : "daily"} />
          </div>
        </div>
      )}
    </SectionCard>
  )
}
