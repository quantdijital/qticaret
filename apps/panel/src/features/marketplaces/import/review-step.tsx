import { useQuery } from "@tanstack/react-query"
import { ArrowRight, Hourglass, PackagePlus, SkipForward } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SearchInput } from "@qticaret/admin-ui/patterns/search-input"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import {
  IMPORT_PAGE_SIZE,
  itemsQuery,
  useDecideItems,
} from "@/features/marketplaces/import/import-api"
import type { ImportItem, ImportRun, ItemsFilter } from "@/features/marketplaces/import/import-api"
import { importActionOf } from "@/features/marketplaces/import/import-model"
import { ConflictDialog } from "@/features/marketplaces/import/conflict-dialog"
import { ItemDialog } from "@/features/marketplaces/import/item-dialog"
import { ReviewCards } from "@/features/marketplaces/import/review-cards"
import { ScanNotes } from "@/features/marketplaces/import/import-parts"
import type { ReviewFilter } from "@/features/marketplaces/import/review-cards"
import { reviewColumns } from "@/features/marketplaces/import/review-columns"
import { errorText } from "@/lib/errors"

const M = "marketplaces.import.review"
/** The server takes this many ids in one decision. */
const IDS_PER_CALL = 500

const filterOf = (card: ReviewFilter, q: string, page: number): ItemsFilter => ({
  ...(card === "waiting"
    ? { action: "unresolved" as const }
    : card === "all"
      ? {}
      : { decision: card }),
  q,
  page,
})

const chunks = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / IDS_PER_CALL) }, (_, index) =>
    ids.slice(index * IDS_PER_CALL, (index + 1) * IDS_PER_CALL)
  )

/**
 * İncele: the scan's counts as cards that narrow the list, the items a
 * page at a time with search, and a choice for many at once ("Aktar",
 * "Atla") or one conflict at a time ("Çöz"). Waiting conflicts never hold
 * the rest back: the seller goes on and they stay for later.
 */
export function ReviewStep({
  channel,
  run,
  writable,
  onNext,
}: {
  channel: MarketplaceChannel
  run: ImportRun
  writable: boolean
  onNext: () => void
}) {
  const { t } = useTranslation()
  const [card, setCard] = useState<ReviewFilter>("all")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(0)
  // Picked rows stay picked across pages: each kept with its item as it was seen
  const [picked, setPicked] = useState<ReadonlyMap<string, ImportItem>>(new Map())
  const selected = new Set(picked.keys())
  const [open, setOpen] = useState<ImportItem | null>(null)
  const [resolving, setResolving] = useState<ImportItem | null>(null)
  const items = useQuery(itemsQuery(channel, run.id, filterOf(card, q, page)))
  const decide = useDecideItems(channel, run.id)
  const [busy, setBusy] = useState(false)
  const rows = items.data?.items
  const setSelected = (next: Set<string>) => {
    setPicked((was) => {
      const kept = new Map<string, ImportItem>()
      for (const id of next) {
        const item = was.get(id) ?? rows?.find((row) => row.id === id)
        if (item) {
          kept.set(id, item)
        }
      }
      return kept
    })
  }
  const editable = writable && (run.status === "ready" || run.status === "done")

  const narrow = (next: ReviewFilter) => {
    setCard(next)
    setPage(0)
  }

  async function apply(kind: "import" | "skip") {
    const ids = [...selected]
    const groups: { action: "create" | "link" | "skip"; ids: string[] }[] = []
    let left = 0
    if (kind === "skip") {
      groups.push({ action: "skip", ids })
    } else {
      const link: string[] = []
      const create: string[] = []
      for (const id of ids) {
        const item = picked.get(id)
        const action = item ? importActionOf(item) : "create"
        if (action === "link") {
          link.push(id)
        } else if (action === "create") {
          create.push(id)
        } else {
          left++
        }
      }
      groups.push({ action: "link", ids: link }, { action: "create", ids: create })
    }
    setBusy(true)
    let updated = 0
    try {
      for (const group of groups) {
        for (const part of chunks(group.ids)) {
          updated += (await decide.mutateAsync({ ids: part, action: group.action })).updated
        }
      }
      setSelected(new Set())
      toast.success(
        t(`${M}.decided.${kind}`, { count: updated, formatted: formatCount(updated) }) +
          (left > 0 ? ` ${t(`${M}.decided.left`, { count: left })}` : "")
      )
    } catch (error) {
      toast.error(errorText(t, error))
    } finally {
      setBusy(false)
    }
  }

  const columns = reviewColumns(t, { writable: editable, onOpen: setOpen, onResolve: setResolving })
  const ready = run.counts.selected
  return (
    <div className="flex flex-col gap-4">
      <ReviewCards counts={run.counts} value={card} onChange={narrow} />
      <ScanNotes run={run} />
      {run.counts.unresolved > 0 ? (
        <Alert data-testid="import-waiting">
          <Hourglass aria-hidden="true" />
          <AlertDescription>{t(`${M}.waiting`, { count: run.counts.unresolved })}</AlertDescription>
          {card !== "waiting" ? (
            <AlertAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  narrow("waiting")
                }}
              >
                {t(`${M}.showWaiting`)}
              </Button>
            </AlertAction>
          ) : null}
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={q}
          onChange={(next) => {
            setQ(next)
            setPage(0)
          }}
          placeholder={t(`${M}.search`)}
          className="w-full sm:w-72"
        />
        {editable ? (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy || selected.size === 0}
              onClick={() => void apply("skip")}
            >
              <SkipForward />
              {t(`${M}.skipSelected`, { count: selected.size })}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy || selected.size === 0}
              title={t(`${M}.importSelectedHint`)}
              onClick={() => void apply("import")}
            >
              <PackagePlus />
              {t(`${M}.importSelected`, { count: selected.size })}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="overflow-hidden rounded-lg border bg-card">
        {items.isError ? (
          <ErrorState text={errorText(t, items.error)} onRetry={() => void items.refetch()} />
        ) : (
          <div className="overflow-x-auto">
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(item) => item.id}
              loading={!rows}
              stale={items.isPlaceholderData}
              empty={t(`${M}.empty`)}
              {...(editable
                ? {
                    selection: {
                      selected,
                      onChange: setSelected,
                      rowLabel: (item: ImportItem) => item.title,
                    },
                  }
                : {})}
            />
          </div>
        )}
        {items.data && items.data.count > IMPORT_PAGE_SIZE ? (
          <Pagination
            page={page}
            pageSize={IMPORT_PAGE_SIZE}
            count={items.data.count}
            onPageChange={setPage}
          />
        ) : null}
      </div>
      <div className="flex flex-col-reverse items-stretch gap-3 rounded-lg border bg-card px-5 py-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground" data-testid="import-ready-count">
          {ready > 0 ? t(`${M}.readyCount`, { count: ready }) : t(`${M}.nothingReady`)}
        </p>
        <Button type="button" disabled={ready === 0} onClick={onNext}>
          {t(`${M}.next`)}
          <ArrowRight />
        </Button>
      </div>
      <ItemDialog
        item={open}
        onClose={() => {
          setOpen(null)
        }}
      />
      <ConflictDialog
        key={resolving?.id ?? "none"}
        channel={channel}
        runId={run.id}
        item={resolving}
        onClose={() => {
          setResolving(null)
        }}
      />
    </div>
  )
}
