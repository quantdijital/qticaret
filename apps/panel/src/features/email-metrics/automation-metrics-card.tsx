import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { errorText } from "@/lib/errors"
import { automationMetricsQuery } from "./api"
import { EngagementTiles } from "./engagement-tiles"

const E = "emailMetrics"

/**
 * The automations' e-mails measured (docs/27 M5): for each one that sent
 * a measured message in the last three months, its opens and clicks.
 * Measurement off, or nothing sent yet: says which, and what to do.
 */
export function AutomationMetricsCard() {
  const { t } = useTranslation()
  const query = useQuery(automationMetricsQuery())
  return (
    <SectionCard
      title={t(`${E}.automations.title`)}
      description={t(`${E}.automations.description`)}
    >
      {query.isError && !query.data ? (
        <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Skeleton className="h-24" />
      ) : query.data.automations.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t(query.data.measuring ? `${E}.automations.none` : `${E}.off`)}
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {query.data.measuring ? null : (
            <p className="text-sm text-muted-foreground">{t(`${E}.off`)}</p>
          )}
          {query.data.automations.map((entry) => (
            <section key={entry.template} className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">
                {t(`settings.notifications.templates.names.${entry.template}`, {
                  defaultValue: entry.template,
                })}
              </h3>
              <EngagementTiles engagement={entry.engagement} />
            </section>
          ))}
          <p className="text-[13px] text-muted-foreground">{t(`${E}.estimateNote`)}</p>
        </div>
      )}
    </SectionCard>
  )
}
