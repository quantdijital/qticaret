import { useState } from "react"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { DeviceToggle, EmailPreview } from "@/features/bulk-messages/editor/preview-card"
import type { PreviewDevice } from "@/features/bulk-messages/editor/frame-document"
import { errorText } from "@/lib/errors"
import type { LiveRenderState } from "./use-live-render"

const D = "bulkMessages.design.preview"

const kilobytes = (bytes: number) => Math.round(bytes / 1024)

/**
 * The block e-mail as typed (docs/27 M3), rendered by the server as a
 * send makes it, at a desktop's or a phone's width; it follows the typing
 * once it rests. Past Gmail's ~102 KB the message would be cut there: the
 * card says so (the e-mail still goes).
 */
export function LivePreviewCard({ live, sender }: { live: LiveRenderState; sender: string }) {
  const { t } = useTranslation()
  const [device, setDevice] = useState<PreviewDevice>("desktop")
  const { query, stale } = live
  const data = query.data
  return (
    <SectionCard
      title={t("bulkMessages.preview.title")}
      description={t(`${D}.hint`)}
      action={<DeviceToggle value={device} onChange={setDevice} />}
    >
      <div className="flex flex-col gap-3">
        {data?.clipped ? (
          <p role="alert" className="text-[13px] text-warning-text">
            {t(`${D}.clipped`, { size: kilobytes(data.bytes) })}
          </p>
        ) : null}
        {query.isError && !data ? (
          <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
        ) : data ? (
          <div
            aria-busy={stale ? true : undefined}
            className={cn("transition-opacity", stale ? "opacity-60" : "")}
          >
            <EmailPreview email={data} sender={sender} device={device} />
            <p className="mt-2 text-xs text-muted-foreground tabular-nums">
              {t(`${D}.size`, { size: kilobytes(data.bytes) })}
            </p>
          </div>
        ) : (
          <Skeleton className="h-64" />
        )}
        {query.isError && data ? (
          <p role="alert" className="text-[13px] text-destructive-text">
            {errorText(t, query.error)}
          </p>
        ) : null}
      </div>
    </SectionCard>
  )
}
