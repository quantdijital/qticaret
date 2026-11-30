import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import type { BulkReport } from "@/features/bulk-messages/api/types"
import { EngagementTiles } from "@/features/email-metrics/engagement-tiles"

const E = "emailMetrics"

/**
 * An e-mail campaign's opens and clicks (docs/27 M5), counted, never by
 * person; delivered is sent less the bounces above. None measured (sent
 * before measurement, or with it off): says so instead of zeros.
 */
export function EngagementCard({ report }: { report: BulkReport }) {
  const { t } = useTranslation()
  if (report.channel !== "email") {
    return null
  }
  return (
    <SectionCard title={t(`${E}.campaign.title`)} description={t(`${E}.campaign.description`)}>
      {report.engagement ? (
        <div className="flex flex-col gap-3">
          <EngagementTiles engagement={report.engagement} />
          <p className="text-[13px] text-muted-foreground">{t(`${E}.estimateNote`)}</p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t(`${E}.campaign.none`)}</p>
      )}
    </SectionCard>
  )
}
