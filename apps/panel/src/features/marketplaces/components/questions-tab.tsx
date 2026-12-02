import { useQuery } from "@tanstack/react-query"
import { MessageSquareReply, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { DataTable } from "@qticaret/admin-ui/patterns/data-table"
import type { Column } from "@qticaret/admin-ui/patterns/data-table"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SearchInput } from "@qticaret/admin-ui/patterns/search-input"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { useCan } from "@/features/auth/api/staff"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { AnswerDialog } from "@/features/marketplaces/components/answer-dialog"
import {
  QUESTIONS_PAGE_SIZE,
  questionsQuery,
  useEraseQuestion,
  waitedHours,
} from "@/features/marketplaces/finance-api"
import type {
  MarketplaceQuestion,
  QuestionStatus,
  QuestionsFilter,
} from "@/features/marketplaces/finance-api"
import { errorText } from "@/lib/errors"

const P = "marketplaces.questions"

const TONES: Record<QuestionStatus, StatusTone> = {
  waiting: "warning",
  pending_approval: "info",
  answered: "success",
  rejected: "danger",
  reported: "neutral",
  unknown: "neutral",
}

const answerable = (row: MarketplaceQuestion) =>
  (row.status === "waiting" || row.status === "rejected") &&
  row.erased_at === null &&
  (row.answer_state === null || row.answer_state === "failed" || row.answer_state === "rejected")

/**
 * The Sorular tab (entegrator-ozellikleri.md §7.1): the channel's customer
 * questions, the ones to answer oldest first with how long they waited;
 * "Yanıtla" sends once. Never shown on the storefront. Answering and
 * erasing (KVKK) are the owner's and admin's.
 */
export function QuestionsTab({ channel }: { channel: MarketplaceChannel }) {
  const { t } = useTranslation()
  const [filter, setFilter] = useState<QuestionsFilter>({ filter: "open", q: "", page: 0 })
  const questions = useQuery(questionsQuery(channel, filter))
  const canWrite = useCan("settings")
  const erase = useEraseQuestion(channel)
  const [answering, setAnswering] = useState<MarketplaceQuestion | null>(null)
  const [erasing, setErasing] = useState<MarketplaceQuestion | null>(null)
  const rows = questions.data?.questions

  const columns: Column<MarketplaceQuestion>[] = [
    {
      key: "question",
      header: t(`${P}.columns.question`),
      fill: true,
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="whitespace-pre-wrap break-words">
            {row.erased_at ? t(`${P}.erased`) : row.text}
          </span>
          <span className="text-xs text-muted-foreground">
            {[row.product_name, row.user_name, formatDateTime(row.asked_at)]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {row.answer_text ? (
            <span className="text-sm text-muted-foreground">
              {t(row.answer_source === "remote" ? `${P}.answeredThere` : `${P}.ourAnswer`)}:{" "}
              {row.answer_text}
            </span>
          ) : null}
          {row.reject_reason || row.answer_error ? (
            <span className="text-xs text-destructive-text">
              {!row.reject_reason && row.answer_error === "outcome_unknown"
                ? t(`${P}.answerUnknown`)
                : t(`${P}.marketplaceSaid`, { text: row.reject_reason ?? row.answer_error })}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: t(`${P}.columns.status`),
      cell: (row) => (
        <StatusBadge tone={row.answer_state === "sending" ? "info" : TONES[row.status]}>
          {t(row.answer_state === "sending" ? `${P}.sending` : `${P}.status.${row.status}`)}
        </StatusBadge>
      ),
    },
    {
      key: "waited",
      header: t(`${P}.columns.waited`),
      align: "right",
      className: "hidden md:table-cell",
      cell: (row) => t(`${P}.hours`, { count: waitedHours(row) }),
    },
    ...(canWrite
      ? [
          {
            key: "action",
            header: <span className="sr-only">{t(`${P}.columns.action`)}</span>,
            align: "right" as const,
            cell: (row: MarketplaceQuestion) => (
              <div className="flex justify-end gap-2">
                {answerable(row) ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setAnswering(row)
                    }}
                  >
                    <MessageSquareReply />
                    {t(`${P}.answer`)}
                  </Button>
                ) : null}
                {row.erased_at ? null : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t(`${P}.erase`)}
                    title={t(`${P}.erase`)}
                    onClick={() => {
                      setErasing(row)
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t(`${P}.intro`)}</p>
      <SearchInput
        value={filter.q}
        onChange={(q) => {
          setFilter((was) => ({ ...was, q, page: 0 }))
        }}
        placeholder={t(`${P}.search`)}
        className="w-full sm:w-64"
      />
      <div className="overflow-hidden rounded-lg border bg-card">
        <FilterTabs
          label={t(`${P}.filterLabel`)}
          value={filter.filter}
          onChange={(key) => {
            setFilter((was) => ({ ...was, filter: key, page: 0 }))
          }}
          tabs={(["open", "answered", "all"] as const).map((key) => ({
            key,
            label: t(`${P}.filters.${key}`),
            ...(key === "open" && questions.data ? { count: questions.data.open_count } : {}),
          }))}
        />
        {questions.isError ? (
          <ErrorState
            text={errorText(t, questions.error)}
            onRetry={() => void questions.refetch()}
          />
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            loading={!rows}
            stale={questions.isPlaceholderData}
            empty={t(`${P}.empty`)}
          />
        )}
        {questions.data && questions.data.count > QUESTIONS_PAGE_SIZE ? (
          <Pagination
            page={filter.page}
            pageSize={QUESTIONS_PAGE_SIZE}
            count={questions.data.count}
            onPageChange={(page) => {
              setFilter((was) => ({ ...was, page }))
            }}
          />
        ) : null}
      </div>
      <AnswerDialog
        channel={channel}
        question={answering}
        min={questions.data?.answer_min ?? 10}
        max={questions.data?.answer_max ?? 2000}
        onClose={() => {
          setAnswering(null)
        }}
      />
      <ConfirmDialog
        open={erasing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setErasing(null)
          }
        }}
        title={t(`${P}.eraseTitle`)}
        description={t(`${P}.eraseDescription`)}
        confirmLabel={t(`${P}.erase`)}
        destructive
        onConfirm={() => {
          if (erasing) {
            erase.mutate(erasing.id, {
              onSuccess: () => toast.success(t(`${P}.erasedToast`)),
              onError: (error) => toast.error(errorText(t, error)),
            })
          }
          setErasing(null)
        }}
      />
    </div>
  )
}
