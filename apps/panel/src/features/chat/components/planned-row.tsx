import { useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CalendarClock, CalendarX2, CircleAlert, MessageSquare, Play, UserX } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { actionFailureText, TONES } from "../actions/action-text"
import { postActionOp } from "../api/actions"
import type { ActionOp } from "../api/actions"
import { refreshPlanned } from "../api/planned"
import { applyAction } from "../api/queries"
import type { PlannedAction } from "../api/types"

/**
 * One planned action on "Planlananlar": its kind, the records it touches,
 * when (the server's sentence), who approved it when it is another's, its
 * state, and what may be done with it from here: run it now (one's own),
 * take the plan or its return off (one's own; anyone's for an owner or an
 * admin), or go to its conversation (one's own only).
 */
export function PlannedRow({ item, onLeave }: { item: PlannedAction; onLeave: () => void }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [busy, setBusy] = useState<ActionOp | null>(null)
  const clicking = useRef(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)

  const click = (op: ActionOp) => {
    if (clicking.current) {
      return
    }
    clicking.current = true
    setBusy(op)
    setNotice(null)
    // "Şimdi uygula" is asked in its own window (with the plan's summary): that is the second answer
    postActionOp(item.action_id, op, op === "run-now")
      .then(({ action, message }) => {
        // Its card in the conversation reads the same, and the outcome lands under it
        if (item.conversation_id !== null) {
          applyAction(client, item.conversation_id, action, message)
        }
      })
      .catch((failure: unknown) => {
        setNotice(actionFailureText(t, failure, op))
      })
      .finally(() => {
        clicking.current = false
        setBusy(null)
        refreshPlanned(client)
      })
  }

  const titleId = `planned-${item.action_id}`
  return (
    <li
      aria-labelledby={titleId}
      data-planned-row={item.status}
      className="flex min-w-0 flex-col gap-2 rounded-md border p-3"
    >
      <div className="flex flex-wrap items-start gap-2">
        <h3 id={titleId} className="min-w-0 flex-1 text-sm leading-6 font-semibold">
          {item.title}
        </h3>
        <StatusBadge tone={TONES[item.status]}>
          {t(`ai.chat.action.status.${item.status}`)}
        </StatusBadge>
      </div>
      {item.summary === "" ? null : <p className="text-sm leading-6 text-pretty">{item.summary}</p>}
      {item.schedule_text === null ? null : (
        <p className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
          <CalendarClock aria-hidden="true" className="mt-1 size-4 shrink-0" />
          <span className="min-w-0 text-pretty">{item.schedule_text}</span>
        </p>
      )}
      {item.orphaned ? (
        <p className="flex items-center gap-1.5 text-xs leading-5 text-warning-text">
          <UserX aria-hidden="true" className="size-3.5 shrink-0" />
          {t("ai.chat.planned.orphaned")}
        </p>
      ) : item.by === null ? null : (
        <p className="text-xs leading-5 text-muted-foreground">
          {t("ai.chat.planned.by", { name: item.by })}
        </p>
      )}
      {item.error?.message ? (
        <p className="flex items-start gap-2 text-sm leading-6 text-warning-text">
          <CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />
          {item.error.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {item.can_run_now ? (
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
        ) : null}
        {item.can_cancel ? (
          <Button
            type="button"
            variant="cancel"
            size="sm"
            disabled={busy !== null}
            onClick={() => {
              click("cancel")
            }}
          >
            <CalendarX2 aria-hidden="true" />
            {t("ai.chat.action.cancelPlan")}
          </Button>
        ) : null}
        {item.can_cancel_revert ? (
          <Button
            type="button"
            variant="cancel"
            size="sm"
            disabled={busy !== null}
            onClick={() => {
              click("cancel-revert")
            }}
          >
            <CalendarX2 aria-hidden="true" />
            {t("ai.chat.action.cancelRevert")}
          </Button>
        ) : null}
        {item.conversation_id === null ? null : (
          <Button asChild variant="ghost" size="sm">
            <Link
              to="/chat/$conversationId"
              params={{ conversationId: item.conversation_id }}
              onClick={onLeave}
            >
              <MessageSquare aria-hidden="true" />
              {t("ai.chat.planned.open")}
            </Link>
          </Button>
        )}
      </div>
      {notice === null ? null : (
        <p role="alert" className="flex items-start gap-2 text-sm leading-6 text-destructive-text">
          <CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />
          {notice}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("ai.chat.action.runNowTitle")}
        description={t("ai.chat.action.runNowText", { summary: item.summary })}
        confirmLabel={t("ai.chat.action.runNowConfirm")}
        onConfirm={() => {
          setAsking(false)
          click("run-now")
        }}
      />
    </li>
  )
}
