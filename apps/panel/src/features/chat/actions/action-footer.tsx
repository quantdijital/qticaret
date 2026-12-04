import { CircleAlert, RotateCcw, RotateCw, Undo2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { AiWorking } from "@qticaret/admin-ui/ui/ai-working"
import { Button } from "@qticaret/admin-ui/ui/button"
import { ScreenChip } from "@/features/assistant/screen-chip"
import type { ActionBlock } from "../api/types"
import { OutcomeLines, PlanRestricted, SecondConfirmDetail, TargetLink } from "./action-extras"
import { PlannedFoot, RevertPlanned } from "./action-planned"
import { minutesLeft, runsLater, secondConfirmText } from "./action-text"
import type { useActionCard } from "./use-action-card"

type Card = ReturnType<typeof useActionCard>

// The draft kinds take back by deleting the draft: their button says so
const DRAFTS = new Set<ActionBlock["kind"]>([
  "promotions.create_code",
  "content.create_draft",
  "campaigns.create_draft",
])

const NOTE = "text-sm leading-6 text-muted-foreground"

/** "Yeniden iste": the person's words back in the box, not sent. */
function AskAgain({ request, onAsk }: { request: string; onAsk: (text: string) => void }) {
  const { t } = useTranslation()
  if (request === "") {
    return null
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        onAsk(request)
      }}
    >
      <RotateCw aria-hidden="true" />
      {t("ai.chat.action.askAgain")}
    </Button>
  )
}

/** Waiting for the click: Onayla, Vazgeç (red), and the time left; a large change asks once more. */
function Pending({ card }: { card: Card }) {
  const { t } = useTranslation()
  const [asking, setAsking] = useState(false)
  const { action, busy } = card
  const left = minutesLeft(action.expires_at, card.now)
  const question = secondConfirmText(t, action)
  const large = question !== null
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy !== null}
          onClick={() => {
            if (large) {
              setAsking(true)
            } else {
              card.confirm()
            }
          }}
        >
          {/* A card with a later time is planned by its click, not run */}
          {t(runsLater(action) ? "ai.chat.action.plan" : "ai.chat.action.confirm")}
        </Button>
        <Button
          type="button"
          variant="cancel"
          size="sm"
          disabled={busy !== null}
          onClick={card.cancel}
        >
          {t("ai.chat.action.cancel")}
        </Button>
      </div>
      <p className="text-xs leading-5 text-muted-foreground sm:ml-auto">
        {left > 1
          ? t("ai.chat.action.expiresIn", { count: left })
          : t("ai.chat.action.expiresSoon")}
      </p>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t(runsLater(action) ? "ai.chat.action.planTitle" : "ai.chat.action.confirmTitle")}
        description={question ?? ""}
        confirmLabel={t(
          runsLater(action) ? "ai.chat.action.planApply" : "ai.chat.action.confirmApply"
        )}
        onConfirm={() => {
          setAsking(false)
          // The second answer goes with the click: the server refuses such a card without it
          card.confirm(true)
        }}
      >
        <SecondConfirmDetail action={action} />
      </ConfirmDialog>
    </div>
  )
}

/** Applying or taking back: the AI at work, then the result; past a minute, "Durumu yenile". */
function Running({ card }: { card: Card }) {
  const { t } = useTranslation()
  // A planned return whose time came reads as taking back
  const undoing = card.view === "undoing" || (card.due && card.view !== "scheduled")
  if (card.gaveUp) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className={NOTE}>{t("ai.chat.action.slow")}</p>
        <Button type="button" variant="outline" size="sm" onClick={card.retryPoll}>
          <RotateCcw aria-hidden="true" />
          {t("ai.chat.action.refresh")}
        </Button>
      </div>
    )
  }
  return (
    <AiWorking className="text-muted-foreground">
      {t(undoing ? "ai.chat.action.undoing" : "ai.chat.action.running")}
    </AiWorking>
  )
}

/** "Geri al" (a draft's "Taslağı sil") and the minutes left, while its window is open. */
function Undo({ card }: { card: Card }) {
  const { t } = useTranslation()
  const { action, busy } = card
  if (!card.undoable) {
    return null
  }
  const left = minutesLeft(action.undo_until, card.now)
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy !== null}
        onClick={card.undo}
      >
        <Undo2 aria-hidden="true" />
        {t(DRAFTS.has(action.kind) ? "ai.chat.action.deleteDraft" : "ai.chat.action.undo")}
      </Button>
      <span className="text-xs leading-5 text-muted-foreground">
        {left > 1 ? t("ai.chat.action.undoIn", { count: left }) : t("ai.chat.action.undoSoon")}
      </span>
    </>
  )
}

/**
 * Done: the server's outcome, "Geri al" while its window is open, the
 * screen to see it on; an undo that could not run says why (the server's
 * sentence) and leaves the change as it is.
 */
function Done({ card }: { card: Card }) {
  const { t } = useTranslation()
  const { action } = card
  return (
    <div className="flex flex-col gap-3">
      {action.result?.text ? <p className="text-sm leading-6">{action.result.text}</p> : null}
      <OutcomeLines action={action} />
      {runsLater(action) ? (
        <p className={NOTE}>
          {t(
            action.ran_by === "person"
              ? "ai.chat.action.ranByPerson"
              : action.ran_by === "scheduler"
                ? "ai.chat.action.ranByScheduler"
                : "ai.chat.action.ranPlanned"
          )}
        </p>
      ) : null}
      {action.error?.message ? (
        <p className="flex items-start gap-2 text-sm leading-6 text-warning-text">
          <CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />
          {action.error.message}
        </p>
      ) : null}
      <PlanRestricted action={action} />
      <div className="flex flex-wrap items-center gap-2">
        <Undo card={card} />
        <RevertPlanned card={card} />
        <TargetLink action={action} />
        {action.screen ? <ScreenChip screenKey={action.screen.key} className="mx-0" /> : null}
      </div>
    </div>
  )
}

/** The card's foot by its state, and a failed click's words under it. */
export function ActionFooter({
  card,
  request,
  onAsk,
}: {
  card: Card
  /** The person's words that asked for this card: "Yeniden iste" puts them back. */
  request: string
  onAsk: (text: string) => void
}) {
  const { t } = useTranslation()
  const { action, view } = card
  const said = action.error?.message ?? ""
  const undid = action.undo_result?.text ?? ""
  const closed =
    view === "cancelled" ? (
      // A plan taken off by a manager or when its approver left says why (the server's sentence)
      <p className={NOTE}>
        {said || t(runsLater(action) ? "ai.chat.action.planCancelled" : "ai.chat.action.cancelled")}
      </p>
    ) : view === "missing" ? (
      <p className={NOTE}>{t("ai.chat.action.missing")}</p>
    ) : view === "undone" ? (
      <p className="text-sm leading-6">{undid || t("ai.chat.action.undone")}</p>
    ) : null
  const again =
    view === "expired"
      ? t("ai.chat.action.expired")
      : view === "stale"
        ? said || t("ai.chat.action.stale")
        : view === "failed"
          ? said || t("ai.chat.action.failed")
          : null
  return (
    <div className="flex flex-col gap-2">
      {view === "proposed" ? <Pending card={card} /> : null}
      {view === "scheduled" && !card.due ? <PlannedFoot card={card} /> : null}
      {view === "confirmed" || view === "undoing" || card.due ? <Running card={card} /> : null}
      {view === "done" && !card.due ? <Done card={card} /> : null}
      {closed}
      {again === null || card.due ? null : (
        <div className="flex flex-col items-start gap-2">
          <p className={NOTE}>{again}</p>
          {view === "failed" ? <OutcomeLines action={action} /> : null}
          <PlanRestricted action={action} />
          {/* A run that broke off half way keeps what it wrote: its undo stays on offer */}
          <div className="flex flex-wrap items-center gap-2">
            <AskAgain request={request} onAsk={onAsk} />
            {view === "failed" ? <Undo card={card} /> : null}
            {/* A run that wrote part of it keeps its planned return (contract change 4 §4) */}
            {view === "failed" ? <RevertPlanned card={card} /> : null}
          </div>
        </div>
      )}
      {card.notice === null ? null : (
        <p role="alert" className="flex items-start gap-2 text-sm leading-6 text-destructive-text">
          <CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />
          {card.notice}
        </p>
      )}
    </div>
  )
}
