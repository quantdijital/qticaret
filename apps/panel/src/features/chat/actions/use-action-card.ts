import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { failureCodeOf } from "@/features/ai/failure-text"
import { getAction, postActionOp } from "../api/actions"
import type { ActionOp } from "../api/actions"
import { refreshPlanned } from "../api/planned"
import { applyAction } from "../api/queries"
import type { ActionBlock, ChatMessage } from "../api/types"
import { actionFailureText, plannedDue, undoOpen, viewOf } from "./action-text"
import type { CardView } from "./action-text"
import { useChatActions } from "./chat-actions-context"

/** How often a running card asks where it stands, and for how long before it stops asking. */
export const POLL_MS = 2_000
export const POLL_MAX_MS = 60_000
/**
 * A planned time that came: the server's job runs every minute and may
 * pick it up a little late, so the card keeps asking longer, every 5 s
 * (browser walk 2026-12-04: it gave up before the job ran and stayed
 * "Planlandı" until a reload).
 */
export const DUE_POLL_MS = 5_000
export const DUE_POLL_MAX_MS = 180_000

/**
 * The time, read again every second while `deadline` names one (the
 * status whose deadline is on the card) and at once when it changes, so a
 * card that has just turned done counts "Geri al"'s minutes from now.
 */
function useClock(deadline: string | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (deadline === null) {
      return undefined
    }
    const tick = () => {
      setNow(Date.now())
    }
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, 1_000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [deadline])
  return now
}

const statusOf = (failure: unknown): number | undefined => {
  const status = (failure as { status?: unknown } | null)?.status
  return typeof status === "number" ? status : undefined
}

/**
 * An action card's life on the page: the state the server last gave
 * (the block, or what a click or a poll answered since), one click at a
 * time, a running card asked about every 2 s until it settles (a minute
 * at most, then "Durumu yenile"), and the clock that turns a waiting
 * card expired and takes "Geri al" away when its time is up.
 */
export function useActionCard(block: ActionBlock) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const { conversationId } = useChatActions()
  const [local, setLocal] = useState<ActionBlock | null>(null)
  // The conversation read again carries the newer state: what this card held is done with
  const [seen, setSeen] = useState(block)
  if (seen !== block) {
    setSeen(block)
    setLocal(null)
  }
  const action = local ?? block
  const id = action.action_id
  const [busy, setBusy] = useState<ActionOp | null>(null)
  const clicking = useRef(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const [gaveUp, setGaveUp] = useState(false)
  const [round, setRound] = useState(0)

  // Ticks while a deadline is on the card: the waiting one's, "Geri al"'s, or a planned time
  const ticking =
    !missing &&
    (action.status === "proposed" ||
      action.status === "scheduled" ||
      action.can_cancel_revert === true ||
      ((action.status === "done" || action.status === "failed") && action.undo_until !== null))
  const now = useClock(ticking ? action.status : null)
  const view: CardView = viewOf(action, now, missing)
  // A planned run or return whose time came: the server's minute job is on it, the card asks
  const due = !missing && plannedDue(action, now)
  const running = !missing && (action.status === "confirmed" || action.status === "undoing" || due)

  const land = (next: ActionBlock, message: ChatMessage | null = null) => {
    setLocal(next)
    setGaveUp(false)
    if (conversationId !== null) {
      applyAction(client, conversationId, next, message)
    }
    // A planned action's state is on "Planlananlar" too
    if (next.schedule || action.schedule) {
      refreshPlanned(client)
    }
  }

  const lost = (failure: unknown) => {
    if (statusOf(failure) === 404) {
      setMissing(true)
    }
  }

  const refresh = (otherwise?: () => void) => {
    getAction(id)
      .then((next) => {
        land(next)
      })
      .catch((failure: unknown) => {
        lost(failure)
        if (statusOf(failure) !== 404) {
          otherwise?.()
        }
      })
  }

  const failed = (failure: unknown, op: ActionOp) => {
    const code = failureCodeOf(failure)
    if (statusOf(failure) === 404 || code === "ai.action_not_found") {
      setMissing(true)
      return
    }
    if (code === "ai.action_in_progress") {
      // The first click is still running: this card waits for it
      setLocal({ ...action, status: op === "undo" ? "undoing" : "confirmed" })
      setGaveUp(false)
      return
    }
    if (code === "ai.action_expired") {
      refresh(() => {
        setLocal({ ...action, status: "expired" })
      })
      return
    }
    if (code === "ai.action_stale") {
      refresh(() => {
        setLocal({ ...action, status: "failed", error: { code, message: "" } })
      })
      return
    }
    if (code === "ai.action_not_open") {
      refresh()
      return
    }
    if (code === "ai.action_schedule_passed") {
      // Its planned time went by before the click: nothing planned, the request is asked again
      setLocal({
        ...action,
        status: "failed",
        error: { code, message: t("ai.chat.action.errors.schedulePassed") },
      })
      return
    }
    setNotice(actionFailureText(t, failure, op))
    if (code === "ai.action_undo_unavailable") {
      refresh()
    }
  }

  const click = (op: ActionOp, twice = false) => {
    if (clicking.current) {
      return
    }
    clicking.current = true
    setBusy(op)
    setNotice(null)
    postActionOp(id, op, twice)
      .then(({ action: next, message }) => {
        land(next, message)
      })
      .catch((failure: unknown) => {
        failed(failure, op)
      })
      .finally(() => {
        clicking.current = false
        setBusy(null)
      })
  }

  // A running card asks where it stands until it settles; past its time it stops asking.
  // A window in the background is not asked for (the time still counts)
  const waiting = due && action.status !== "confirmed" && action.status !== "undoing"
  useEffect(() => {
    if (!running || gaveUp) {
      return undefined
    }
    let stopped = false
    let timer: number | undefined
    const started = Date.now()
    const every = waiting ? DUE_POLL_MS : POLL_MS
    const most = waiting ? DUE_POLL_MAX_MS : POLL_MAX_MS
    const next = () => {
      timer = window.setTimeout(() => {
        if (document.visibilityState === "hidden") {
          if (Date.now() - started >= most) {
            setGaveUp(true)
          } else {
            next()
          }
          return
        }
        getAction(id)
          .then((answer) => {
            if (!stopped) {
              land(answer)
            }
          })
          .catch((failure: unknown) => {
            if (!stopped) {
              lost(failure)
            }
          })
          .finally(() => {
            if (stopped) {
              return
            }
            if (Date.now() - started >= most) {
              setGaveUp(true)
            } else {
              next()
            }
          })
      }, every)
    }
    next()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
    // A new round ("Durumu yenile") or a new state starts it again; `land` is new every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, gaveUp, id, round, waiting])

  return {
    action,
    view,
    now: now,
    busy,
    notice,
    gaveUp,
    /** A planned run or return whose time came: the job is on it. */
    due,
    undoable: !missing && undoOpen(action, now),
    /** `twice`: the second question was asked and answered (the server needs it on such a card). */
    confirm: (twice = false) => {
      click("confirm", twice)
    },
    cancel: () => {
      click("cancel")
    },
    undo: () => {
      click("undo")
    },
    /** "Şimdi uygula" on a planned card. */
    runNow: (twice = false) => {
      click("run-now", twice)
    },
    /** "Geri dönüşü iptal et": the planned return taken off, the change stays. */
    cancelRevert: () => {
      click("cancel-revert")
    },
    /** "Durumu yenile": asked once now, and polled again. */
    retryPoll: () => {
      setGaveUp(false)
      setRound((value) => value + 1)
      refresh()
    },
  }
}
