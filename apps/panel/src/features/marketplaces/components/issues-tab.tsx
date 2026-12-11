import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { RotateCcw, Wrench } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { FilterBar } from "@qticaret/admin-ui/patterns/filter-bar"
import type { FilterDef, FilterValue } from "@qticaret/admin-ui/patterns/filter-bar"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatDateTime, formatRelative } from "@qticaret/admin-ui/lib/format"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import {
  ISSUE_STATES,
  ISSUE_SUBJECTS,
  ISSUE_TRIGGERS,
  issueFieldKey,
  issueFixOf,
} from "@/features/marketplaces/issue-fix"
import { importIssueReasonKey } from "@/features/marketplaces/import/import-model"
import { isRetryable } from "@/features/marketplaces/listing-state"
import { ISSUES_PAGE_SIZE, issuesQuery, useRetryIssues } from "@/features/marketplaces/listings-api"
import type { IssuesFilter, MarketplaceIssue } from "@/features/marketplaces/listings-api"
import { errorText } from "@/lib/errors"

const I = "marketplaces.issues"

type Subject = (typeof ISSUE_SUBJECTS)[number]

/** "Düzelt": the product's page, or this page's Eşleme or Genel tab. */
function FixLink({ issue, channel }: { issue: MarketplaceIssue; channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const fix = issueFixOf(issue)
  if (!fix) {
    return null
  }
  const icon = <Wrench />
  if (fix.kind === "product") {
    return (
      <Button asChild size="sm" variant="outline">
        <Link to="/products/$id" params={{ id: fix.productId }}>
          {icon}
          {t(`${I}.fix`)}
        </Link>
      </Button>
    )
  }
  if (fix.kind === "import") {
    return (
      <Button asChild size="sm" variant="outline">
        <Link to="/settings/marketplaces/$channel/import" params={{ channel }}>
          {icon}
          {t(`${I}.fix`)}
        </Link>
      </Button>
    )
  }
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      title={t(`${I}.fixTabs.${fix.tab}`)}
      onClick={() => {
        void navigate({
          to: ".",
          search: (previous: Record<string, unknown>) => ({ ...previous, part: fix.tab }),
        })
      }}
    >
      {icon}
      {t(`${I}.fix`)}
    </Button>
  )
}

/**
 * The Issues tab (standard §3): each problem with our summary beside the
 * marketplace's sentence as it came, first and last seen, attempts, "Düzelt"
 * to the screen where it is fixed, and "Tekrar dene" by row or for those
 * picked (listing issues only; the other jobs retry on their own). Narrowed
 * on the server by state, kind and subject; the kind is in the address
 * (`?trigger=`), so a bell alert opens its own issues.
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
  const [status, setStatus] = useState<IssuesFilter["status"]>("open")
  const [subject, setSubject] = useState<Subject | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // A page belongs to its filters: another state, kind or subject starts from the first
  const filterKey = `${status}|${trigger ?? ""}|${subject ?? ""}`
  const [paging, setPaging] = useState({ key: filterKey, page: 0 })
  const page = paging.key === filterKey ? paging.page : 0
  const issues = useQuery(issuesQuery(channel, { status, trigger, subject, page }))
  const retry = useRetryIssues(channel)
  const rows = issues.data?.issues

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

  const triggerLabel = (kind: string) => t(`${I}.triggers.${kind}`, { defaultValue: kind })
  const filters: FilterDef[] = [
    {
      key: "trigger",
      kind: "single",
      label: t(`${I}.kindLabel`),
      options: ISSUE_TRIGGERS.map((kind) => ({ value: kind, label: triggerLabel(kind) })),
      format: triggerLabel,
    },
    {
      key: "subject",
      kind: "single",
      label: t(`${I}.subjectLabel`),
      options: ISSUE_SUBJECTS.map((each) => ({
        value: each,
        label: t(`${I}.subjects.${each}`),
      })),
    },
  ]
  const onFilter = (key: string, value: FilterValue) => {
    const text = typeof value === "string" && value !== "" ? value : null
    if (key === "trigger") {
      setTrigger(text)
      return
    }
    setSelected(new Set())
    setSubject(ISSUE_SUBJECTS.find((each) => each === text) ?? null)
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
            {issueFieldKey(issue.field) ? ` · ${t(issueFieldKey(issue.field) ?? "")}` : ""}
          </span>
          <span className="text-xs text-muted-foreground">
            {t(`${I}.subjects.${issue.subject_type}`)} · {triggerLabel(issue.trigger_type)}
          </span>
          {/* A whole import run that stalled (contract change 4) has no product title */}
          {!issue.text && issue.remote_code === "import_stalled" ? (
            <span className="text-[13px] text-muted-foreground">{t(`${I}.importStalled`)}</span>
          ) : null}
          {!issue.text && issue.remote_code === "import_scan_stale" ? (
            <span className="text-[13px] text-muted-foreground">{t(`${I}.importScanStale`)}</span>
          ) : null}
          {/* A variant the content send keeps from opening a second listing (contract change 6) */}
          {issue.code === "listing_unlinked" ? (
            <span className="text-[13px] text-muted-foreground">{t(`${I}.listingUnlinked`)}</span>
          ) : null}
          {/* An import item says why: its error or its conflict, not only "aktarılamadı" */}
          {importIssueReasonKey(issue) ? (
            <span className="text-[13px] text-muted-foreground">
              {t(importIssueReasonKey(issue) ?? "")}
            </span>
          ) : null}
          {issue.text ? (
            <blockquote className="rounded-md bg-muted/50 px-3 py-2 text-[13px] break-words whitespace-pre-wrap">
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
      cell: (issue) => (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <FixLink issue={issue} channel={channel} />
          {isRetryable(issue) ? (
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
          ) : null}
        </div>
      ),
    },
  ]

  const retryable = (rows ?? []).filter(isRetryable)
  const picked = retryable.filter((issue) => selected.has(issue.id)).map((issue) => issue.id)

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        filters={filters}
        values={{ trigger: trigger ?? undefined, subject: subject ?? undefined }}
        onChange={onFilter}
        onClear={() => {
          setTrigger(null)
          setSubject(null)
        }}
        actions={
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
        }
      />
      <div className="overflow-hidden rounded-xl border bg-card">
        <FilterTabs
          label={t(`${I}.stateLabel`)}
          value={status}
          onChange={(next) => {
            setStatus(next)
            setSelected(new Set())
          }}
          tabs={ISSUE_STATES.map((key) => ({ key, label: t(`${I}.states.${key}`) }))}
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
        {issues.data && issues.data.count > ISSUES_PAGE_SIZE ? (
          <Pagination
            page={page}
            pageSize={ISSUES_PAGE_SIZE}
            count={issues.data.count}
            onPageChange={(next) => {
              setSelected(new Set())
              setPaging({ key: filterKey, page: next })
            }}
          />
        ) : null}
      </div>
    </div>
  )
}
