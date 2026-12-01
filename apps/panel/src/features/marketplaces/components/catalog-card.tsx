import { Loader2, RefreshCw } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useAfterRefresh, useRefreshCatalog } from "@/features/marketplaces/api"
import type { MarketplaceChannel, MarketplaceOverview } from "@/features/marketplaces/api"
import { errorText } from "@/lib/errors"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"

/**
 * The marketplace's category list as kept here: when it was last read, how many
 * categories products can go in, and the button to read it now (it is
 * read again every week on its own).
 */
export function CatalogCard({
  channel,
  overview,
  connected,
}: {
  channel: MarketplaceChannel
  overview: MarketplaceOverview
  connected: boolean
}) {
  const { t } = useTranslation()
  const C = `marketplaces.${channel}.catalog`
  const refresh = useRefreshCatalog(channel)
  const running = overview.refresh_running
  useAfterRefresh(channel, running)
  const refreshed = overview.catalog_refreshed_at
  return (
    <SectionCard title={t(`${C}.title`)} description={t(`${C}.description`)}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          {refreshed
            ? t(`${C}.state`, {
                count: overview.leaf_categories,
                date: formatDateTime(refreshed),
              })
            : t(`${C}.never`)}
        </p>
        {overview.catalog_error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {t(`${C}.errors.${overview.catalog_error}`, {
                defaultValue: t(`${C}.errors.unknown`),
              })}
            </AlertDescription>
          </Alert>
        ) : null}
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={!connected || refresh.isPending || running}
            onClick={() => {
              refresh.mutate(undefined, {
                onSuccess: () => toast.success(t(`${C}.refreshStarted`)),
                onError: (error) => toast.error(errorText(t, error)),
              })
            }}
          >
            {refresh.isPending || running ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {running ? t(`${C}.running`) : t(`${C}.refresh`)}
          </Button>
          {!connected ? (
            <p className="mt-2 text-[13px] text-muted-foreground">{t(`${C}.connectFirst`)}</p>
          ) : null}
        </div>
      </div>
    </SectionCard>
  )
}
