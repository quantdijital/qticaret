import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { RotateCcw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { formatDateTime, formatRelative } from "@qticaret/admin-ui/lib/format"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { isRetryable, issuesOfTrigger, triggersOf } from "@/features/marketplaces/listing-state"
import { issuesQuery, useRetryIssues } from "@/features/marketplaces/listings-api"
import type { MarketplaceIssue } from "@/features/marketplaces/listings-api"
import { errorText } from "@/lib/errors"

const I = "marketplaces.issues"
const ALL = "all"

/**
 * The Issues tab (standard §3): each problem with our summary beside the
 * marketplace's sentence as it came, first and last seen, attempts, and
 * "Tekrar dene" by row or for those picked (listing issues only; the
 * other jobs retry on their own). Filtered by state and kind; the kind is
 * in the address (`?trigger=`), so a bell alert opens its own issues.
 */
export function IssuesTab({
  channel,
  trigger,
}: {
  channel: MarketplaceChannel
  trigger: string | null
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [state, setState] = useState<"open" | "all">("open")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const issues = useQuery(issuesQuery(channel, state))
  const retry = useRetryIssues(channel)
  const all = issues.data?.issues
  const rows = all ? issuesOfTrigger(all, trigger) : undefined
  const kinds = triggersOf(all ?? [])
  if (trigger && !kinds.includes(trigger)) {
    kinds.unshift(trigger)
  }

  const setTrigger = (next: string | null) => {
    setSelected(new Set())
    void navigate({
      to: ".",
      search: (previous: Record<string, unknown>) => {
        const rest = { ...previous }
        delete rest["trigger"]
        return next ? { ...rest, trigger: next } : rest
      },
      replace: true,
      resetScroll: false,
    })
  }

  const send = (ids: string[]) => {
    retry.mutate(ids, {
      onSuccess: () => {
        toast.success(t(`${I}.retried`, { count: ids.length }))
        setSelected(new Set())
      },
      onError: (error) => toast.error(errorText(t, error)),
    })
  }

  const columns: Column<MarketplaceIssue>[] = [
    {
      key: "issue",
      header: t(`${I}.columns.issue`),
      fill: true,
      cell: (issue) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-medium">
            {t(`marketplaces.issueCodes.${issue.code}`, { defaultValue: issue.code })}
            {issue.field ? ` · ${issue.field}` : ""}
          </span>
          <span className="text-xs text-muted-foreground">
            {t(`${I}.subjects.${issue.subject_type}`)} ·{" "}
            {t(`${I}.triggers.${issue.trigger_type}`, { defaultValue: issue.trigger_type })}
          </span>
          {issue.text ? (
            <blockquote className="border-l-2 pl-2 text-[13px] break-words whitespace-pre-wrap">
              <span className="sr-only">{t(`${I}.remoteText`)}: </span>
              {issue.text}
            </blockquote>
          ) : null}
        </div>
      ),
    },
    {
      key: "seen",
      header: t(`${I}.columns.seen`),
      cell: (issue) => (
        <div className="flex flex-col text-[13px]" title={formatDateTime(issue.first_seen_at)}>
          <span>{formatRelative(issue.last_seen_at)}</span>
          <span className="text-muted-foreground">
            {t(`${I}.firstSeen`, { date: formatDateTime(issue.first_seen_at) })}
          </span>
        </div>
      ),
    },
    {
      key: "attempts",
      header: t(`${I}.columns.attempts`),
      align: "right",
      cell: (issue) => <span className="tabular">{issue.attempts}</span>,
    },
    {
      key: "action",
      header: <span className="sr-only">{t(`${I}.columns.action`)}</span>,
      align: "right",
      cell: (issue) =>
        isRetryable(issue) ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={retry.isPending}
            onClick={() => {
              send([issue.id])
            }}
          >
            <RotateCcw />
            {t(`${I}.retry`)}
          </Button>
        ) : issue.resolved_at ? (
          <span className="text-[13px] text-muted-foreground">{t(`${I}.resolved`)}</span>
        ) : issue.transient ? (
          <span className="text-[13px] text-muted-foreground">{t(`${I}.retriesItself`)}</span>
        ) : null,
    },
  ]

  const retryable = (rows ?? []).filter(isRetryable)
  const picked = retryable.filter((issue) => selected.has(issue.id)).map((issue) => issue.id)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={trigger ?? ALL}
          onValueChange={(value) => {
            setTrigger(value === ALL ? null : value)
          }}
        >
          <SelectTrigger className="w-full sm:w-72" aria-label={t(`${I}.kindLabel`)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t(`${I}.allKinds`)}</SelectItem>
            {kinds.map((kind) => (
              <SelectItem key={kind} value={kind}>
                {t(`${I}.triggers.${kind}`, { defaultValue: kind })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          className="ml-auto"
          disabled={retry.isPending || (picked.length === 0 && retryable.length === 0)}
          onClick={() => {
            send(picked.length > 0 ? picked : retryable.map((issue) => issue.id))
          }}
        >
          <RotateCcw />
          {picked.length > 0
            ? t(`${I}.retrySelected`, { count: picked.length })
            : t(`${I}.retryAll`, { count: retryable.length })}
        </Button>
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        <FilterTabs
          label={t(`${I}.stateLabel`)}
          value={state}
          onChange={(next) => {
            setState(next)
            setSelected(new Set())
          }}
          tabs={[
            { key: "open", label: t(`${I}.states.open`) },
            { key: "all", label: t(`${I}.states.all`) },
          ]}
        />
        {issues.isError ? (
          <ErrorState text={errorText(t, issues.error)} onRetry={() => void issues.refetch()} />
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(issue) => issue.id}
            loading={!rows}
            stale={issues.isPlaceholderData}
            empty={t(`${I}.empty`)}
            selection={{
              selected,
              onChange: (next) => {
                // Only an issue sent again by hand can be picked
                const ids = new Set(retryable.map((issue) => issue.id))
                setSelected(new Set([...next].filter((id) => ids.has(id))))
              },
              rowLabel: (issue) =>
                t(`marketplaces.issueCodes.${issue.code}`, { defaultValue: issue.code }),
            }}
          />
        )}
      </div>
    </div>
  )
}
