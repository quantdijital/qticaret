import { ShieldCheck, TriangleAlert } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { AiAura, useAiAuraState } from "@qticaret/admin-ui/ui/ai-aura"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { ActionBlock } from "../api/types"
import { ExternalLinkStrip } from "./action-extras"
import { bodyLabelOf, namesBody, wrapsOf } from "./action-kinds"
import { ActionFooter } from "./action-footer"
import { ActionRowsDialog, ActionRowsTable } from "./action-rows"
import { ScheduleLine } from "./action-planned"
import { TONES, hasRun } from "./action-text"
import type { CardView } from "./action-text"
import { useActionCard } from "./use-action-card"
import { useChatActions } from "./chat-actions-context"

/** Rows the card shows itself; the rest behind "Tümünü gör". */
export const PREVIEW_ROWS = 5

/**
 * "12 kayıttan 10 tanesi değişecek, 1'i zaten öyle, 1'i atlanacak": the
 * server's counts in our words, in the past once the change ran.
 */
function CountsLine({
  counts,
  result,
  ran,
}: {
  counts: ActionBlock["counts"]
  result: ActionBlock["result"]
  ran: boolean
}) {
  const { t } = useTranslation()
  if (counts.targets === 0) {
    return null
  }
  const tense = ran ? "counts.past" : "counts"
  // Once it ran, what it changed is the outcome's count, not the preview's
  const changed = ran && result !== null ? result.changed : counts.changed
  const parts = [
    t(`ai.chat.action.${tense}.changed`, {
      targets: formatCount(counts.targets),
      changed: formatCount(changed),
    }),
    ...(counts.unchanged > 0
      ? [t(`ai.chat.action.${tense}.unchanged`, { count: formatCount(counts.unchanged) })]
      : []),
    ...(counts.skipped > 0
      ? [t(`ai.chat.action.${tense}.skipped`, { count: formatCount(counts.skipped) })]
      : []),
  ]
  return <p className="tabular text-sm leading-6 text-muted-foreground">{parts.join(", ")}</p>
}

/** The card's state in words for a screen reader, said only when it changes on the page. */
function useSaidState(view: CardView, title: string): string {
  const { t } = useTranslation()
  const [shown, setShown] = useState(view)
  const [said, setSaid] = useState("")
  if (shown !== view) {
    setShown(view)
    setSaid(t("ai.chat.action.said", { title, status: t(`ai.chat.action.status.${view}`) }))
  }
  return said
}

interface ActionCardProps {
  block: ActionBlock
  /** The person's words that asked for it ("Yeniden iste" puts them back in the box). */
  request: string
  /** Landed just now on this page: the keyboard moves to it. */
  fresh?: boolean
}

/**
 * A change the chat prepared (adr/0093 Ek 2026-12-04), for the person to
 * approve or turn down. Everything inside the frame is the server's: its
 * title, its sentence, the values, the rows and the warnings; the model's
 * own words stay in the reply above. Nothing is written until "Onayla".
 */
export function ActionCard({ block, request, fresh = false }: ActionCardProps) {
  const { t } = useTranslation()
  const { prefill } = useChatActions()
  const card = useActionCard(block)
  const { action, view } = card
  const titleId = useId()
  const bodyId = useId()
  const frame = useRef<HTMLDivElement>(null)
  const [all, setAll] = useState(false)
  const running = view === "confirmed" || view === "undoing" || card.due
  const settled = useAiAuraState(running)
  const said = useSaidState(view, action.title)

  // A card that just landed takes the keyboard, so Onayla is one Tab away
  useEffect(() => {
    if (!fresh || block.status !== "proposed") {
      return undefined
    }
    const timer = window.setTimeout(() => {
      frame.current?.focus({ preventScroll: true })
    }, 0)
    return () => {
      window.clearTimeout(timer)
    }
    // Once, on landing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const table = action.table
  const shown = table ? table.rows.slice(0, PREVIEW_ROWS) : []
  return (
    <AiAura
      ref={frame}
      role="group"
      tabIndex={-1}
      aria-labelledby={titleId}
      data-action-card={view}
      state={running ? "active" : settled}
      fill="card"
      lift="none"
      className="flex min-w-0 flex-col gap-3 rounded-lg bg-card p-3 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-4"
    >
      <div className="flex items-start gap-2">
        <AiSparkle className="mt-1" />
        <h3 id={titleId} className="min-w-0 flex-1 text-sm leading-6 font-semibold text-pretty">
          {action.title}
        </h3>
        <StatusBadge tone={TONES[view]}>{t(`ai.chat.action.status.${view}`)}</StatusBadge>
      </div>
      <ExternalLinkStrip action={action} />
      {action.summary === "" ? null : (
        <p className="text-[15px] leading-6 text-pretty">{action.summary}</p>
      )}
      {action.fields.length > 0 ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm leading-6">
          {action.fields.map((field) => (
            <div key={field.label} className="contents">
              <dt className="text-muted-foreground">{field.label}</dt>
              <dd className="min-w-0 break-words">{field.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <ScheduleLine card={card} />
      {table ? (
        <CountsLine counts={action.counts} result={action.result} ran={hasRun(view)} />
      ) : null}
      {action.warnings.length > 0 ? (
        <ul aria-label={t("ai.chat.action.warnings")} className="flex flex-col gap-1">
          {action.warnings.map((warning) =>
            // The credits an AI run may spend read in the AI's colour, not as a warning
            warning.code === "ai_credits" ? (
              <li key={warning.code} className="flex items-start gap-2 text-sm leading-6">
                <AiSparkle className="mt-1" />
                {warning.text}
              </li>
            ) : (
              <li
                key={warning.code}
                className="flex items-start gap-2 text-sm leading-6 text-warning-text"
              >
                <TriangleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />
                {warning.text}
              </li>
            )
          )}
        </ul>
      ) : null}
      {action.body === null ? null : (
        <div className="flex min-w-0 flex-col gap-1">
          {namesBody(action.kind) ? (
            <p id={bodyId} className="text-[13px] font-medium text-muted-foreground">
              {t(bodyLabelOf(action.kind))}
            </p>
          ) : null}
          <div
            tabIndex={0}
            {...(namesBody(action.kind)
              ? { "aria-labelledby": bodyId }
              : { "aria-label": t(bodyLabelOf(action.kind)) })}
            className="max-h-48 overflow-y-auto rounded-md border bg-muted/40 p-3 text-sm leading-6 break-words whitespace-pre-wrap"
          >
            {action.body}
          </div>
        </div>
      )}
      {table ? (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="overflow-hidden rounded-md border">
            <ActionRowsTable
              label={action.title}
              columns={table.columns}
              rows={shown}
              currency={table.currency}
              wrap={wrapsOf(action.kind)}
            />
          </div>
          {table.total_rows > shown.length ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                setAll(true)
              }}
            >
              {t("ai.chat.action.seeAll", { count: table.total_rows })}
            </Button>
          ) : null}
          <ActionRowsDialog
            open={all}
            onOpenChange={setAll}
            actionId={action.action_id}
            title={action.title}
            total={table.total_rows}
            wrap={wrapsOf(action.kind)}
          />
        </div>
      ) : null}
      <ActionFooter card={card} request={request} onAsk={prefill} />
      {view === "proposed" ? (
        <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {t("ai.chat.action.serverNote")}
        </p>
      ) : null}
      <span role="status" className="sr-only">
        {said}
      </span>
    </AiAura>
  )
}
