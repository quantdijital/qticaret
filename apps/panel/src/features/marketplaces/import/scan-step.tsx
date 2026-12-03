import { CircleAlert, Loader2, ScanSearch } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Progress } from "@qticaret/admin-ui/ui/progress"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { CHANNEL_NAMES } from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import {
  failureCode,
  isActive,
  useCancelRun,
  useStartScan,
} from "@/features/marketplaces/import/import-api"
import type { ImportRun } from "@/features/marketplaces/import/import-api"
import { SwitchRow } from "@/features/marketplaces/import/import-parts"
import { serverErrorKey } from "@/features/marketplaces/import/import-model"
import { errorText } from "@/lib/errors"

const M = "marketplaces.import.scan"

/** Refusals of a start said in the screen's own words; the rest as the server put them. */
const OWN_WORDS = new Set([
  "marketplaces.import_active",
  "marketplaces.not_connected",
  "marketplaces.channel_suspended",
])

/**
 * Tara: what the scan does (reads every product, sorts it, writes
 * nothing), whether archived ones come too, and the start; while it runs
 * the pages read and the products found so far, and "Durdur".
 */
export function ScanStep({
  channel,
  run,
  writable,
}: {
  channel: MarketplaceChannel
  run: ImportRun | null
  writable: boolean
}) {
  const { t } = useTranslation()
  const name = CHANNEL_NAMES[channel]
  const start = useStartScan(channel)
  const cancel = useCancelRun(channel)
  const [archived, setArchived] = useState(false)

  if (run && isActive(run)) {
    return (
      <SectionCard title={t(`${M}.runningTitle`, { name })} description={t(`${M}.runningHint`)}>
        <div className="flex flex-col gap-4" data-testid="import-scanning">
          <div className="flex items-center gap-3 text-sm">
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
            <span aria-live="polite">
              {run.status === "queued"
                ? t(`${M}.queued`)
                : t(`${M}.progress`, {
                    pages: formatCount(run.scanned_pages),
                    products: formatCount(run.counts.total),
                    variants: formatCount(run.counts.variants),
                  })}
            </span>
          </div>
          {/* No total is known before the last page: the bar only shows it is moving */}
          <Progress
            value={null}
            className="animate-pulse"
            aria-label={t(`${M}.runningTitle`, { name })}
          />
          {writable ? (
            <div>
              <Button
                type="button"
                variant="cancel"
                disabled={cancel.isPending || run.cancel_requested}
                onClick={() => {
                  cancel.mutate(run.id)
                }}
              >
                {run.cancel_requested ? t(`${M}.stopping`) : t(`${M}.stop`)}
              </Button>
            </div>
          ) : null}
          {cancel.isError ? (
            <p className="text-sm text-destructive-text">{errorText(t, cancel.error)}</p>
          ) : null}
        </div>
      </SectionCard>
    )
  }

  const code = start.isError ? failureCode(start.error) : null
  const scanFailed = run?.status === "failed"
  return (
    <SectionCard title={t(`${M}.title`, { name })} description={t(`${M}.hint`, { name })}>
      <div className="flex flex-col gap-5">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
          <li>{t(`${M}.points.read`, { name })}</li>
          <li>{t(`${M}.points.sort`)}</li>
          <li>{t(`${M}.points.nothingWritten`)}</li>
        </ul>
        {scanFailed ? (
          <Alert variant="destructive" data-testid="import-scan-failed">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>
              {t(serverErrorKey(run.last_error), {
                defaultValue: t("marketplaces.import.serverErrors.unknown"),
              })}
            </AlertDescription>
          </Alert>
        ) : null}
        {run?.status === "cancelled" ? (
          <p className="text-sm text-muted-foreground">{t(`${M}.cancelled`)}</p>
        ) : null}
        <SwitchRow
          id="import-include-archived"
          label={t(`${M}.archived`)}
          hint={t(`${M}.archivedHint`, { name })}
          checked={archived}
          onChange={setArchived}
          disabled={!writable}
        />
        {start.isError ? (
          <p className="text-sm text-destructive-text" role="alert">
            {code && OWN_WORDS.has(code)
              ? t(serverErrorKey(code), { name })
              : errorText(t, start.error)}
          </p>
        ) : null}
        <div>
          <Button
            type="button"
            disabled={!writable || start.isPending}
            onClick={() => {
              start.mutate({ include_archived: archived })
            }}
          >
            {start.isPending ? <Loader2 className="animate-spin" /> : <ScanSearch />}
            {scanFailed || run?.status === "cancelled" ? t(`${M}.again`) : t(`${M}.start`)}
          </Button>
        </div>
      </div>
    </SectionCard>
  )
}
