import { CalendarClock, CalendarX2, Play } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { Button } from "@qticaret/admin-ui/ui/button"
import { SecondConfirmDetail } from "./action-extras"
import { secondConfirmText, timeUntil } from "./action-text"
import type { useActionCard } from "./use-action-card"

/**
 * A planned card's parts (adr/0093 Ek "Planlı eylemler"): when it runs
 * and when it is put back (the server's sentence, in the shop's time
 * zone), "Şimdi uygula" and "Planı iptal et" while it waits, and
 * "Geri dönüşü iptal et" once it ran with a return still ahead.
 */

type Card = ReturnType<typeof useActionCard>

/** The time the live hint counts to: the run while it waits, the return once it ran. */
function aheadOf(card: Card): string | null {
  const schedule = card.action.schedule
  if (!schedule) {
    return null
  }
  if (card.view === "scheduled" || card.view === "proposed") {
    return schedule.run_at
  }
  return card.action.can_cancel_revert === true ? schedule.revert_at : null
}

/** "Cuma 12 Aralık 09:00'da uygulanacak · … eski haline dönecek" and "(2 gün sonra)". */
export function ScheduleLine({ card }: { card: Card }) {
  const { i18n } = useTranslation()
  const schedule = card.action.schedule
  if (!schedule) {
    return null
  }
  const live = card.view === "scheduled" || card.action.can_cancel_revert === true
  const hint = live ? timeUntil(aheadOf(card), card.now, i18n.language) : null
  return (
    <p
      data-action-schedule=""
      className="flex items-start gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm leading-6"
    >
      <CalendarClock aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 text-pretty">
        {schedule.text}
        {hint === null ? null : <span className="text-muted-foreground"> ({hint})</span>}
      </span>
    </p>
  )
}

/** Waiting for its time: "Şimdi uygula" (asked once more) and "Planı iptal et" (red). */
export function PlannedFoot({ card }: { card: Card }) {
  const { t } = useTranslation()
  const [asking, setAsking] = useState(false)
  const { action, busy } = card
  return (
    <div className="flex flex-wrap items-center gap-2">
      {action.can_run_now === false ? null : (
        <Button
          type="button"
          size="sm"
          disabled={busy !== null}
          onClick={() => {
            setAsking(true)
          }}
        >
          <Play aria-hidden="true" />
          {t("ai.chat.action.runNow")}
        </Button>
      )}
      <Button
        type="button"
        variant="cancel"
        size="sm"
        disabled={busy !== null}
        onClick={card.cancel}
      >
        <CalendarX2 aria-hidden="true" />
        {t("ai.chat.action.cancelPlan")}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("ai.chat.action.runNowTitle")}
        description={t("ai.chat.action.runNowText", { summary: action.summary })}
        confirmLabel={t("ai.chat.action.runNowConfirm")}
        onConfirm={() => {
          setAsking(false)
          // This window is the second question too: the server needs the answer on such a card
          card.runNow(secondConfirmText(t, action) !== null)
        }}
      >
        {secondConfirmText(t, action) === null ? null : (
          <SecondConfirmDetail action={action} question={secondConfirmText(t, action)} />
        )}
      </ConfirmDialog>
    </div>
  )
}

/** Done with its return still ahead: the return can be taken off; the change then stays. */
export function RevertPlanned({ card }: { card: Card }) {
  const { t } = useTranslation()
  if (card.action.can_cancel_revert !== true) {
    return null
  }
  return (
    <Button
      type="button"
      variant="cancel"
      size="sm"
      disabled={card.busy !== null}
      onClick={card.cancelRevert}
    >
      <CalendarX2 aria-hidden="true" />
      {t("ai.chat.action.cancelRevert")}
    </Button>
  )
}
