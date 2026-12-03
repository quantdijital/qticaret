import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { TURN_HARD_CAP_MS } from "./api/chat"
import { awaitRepeatedTurn, baselineOf, repeatedTurnOf } from "./api/repeat"
import type { TurnBaseline } from "./api/repeat"
import { sendChatTurn } from "./api/stream"
import { applyTurn } from "./api/queries"
import { MESSAGE_MAX } from "./api/types"
import type { ChatStep, Conversation } from "./api/types"

/** A message on its way or failed: the conversation it was written in (null: a new one) and its words. */
export interface Turn {
  conversationId: string | null
  text: string
  /** The message's id for the backend: the same when it is sent again ("Yeniden dene"). */
  turnId: string
  /** What the page held when it was first sent, to tell its answer by (`api/repeat.ts`). */
  baseline: TurnBaseline
}

export interface FailedTurn extends Turn {
  error: unknown
}

export interface PendingTurn extends Turn {
  /** Answered, a new conversation's: kept on the page until the address has moved to it. */
  landed: boolean
  /** The steps heard so far, the current one last. */
  steps: ChatStep[]
}

interface ChatTurnOptions {
  /** The open conversation; null on the empty page. */
  openId: string | null
  /** A new conversation was answered while its page was still open: the address moves to it. */
  onCreated: (conversation: Conversation) => void
}

/** The steps a turn may list; past it, the oldest go (a turn makes at most 8 calls and 14 tools). */
const MAX_STEPS = 30

/**
 * One turn at a time: the person's words shown at once, the turn's live
 * steps ("Satış raporu okunuyor…") until the answer lands in the caches,
 * or the failure kept beside the words so they can be sent again (with
 * another service when the backend offers some).
 */
export function useChatTurn({ openId, onCreated }: ChatTurnOptions) {
  const client = useQueryClient()
  const { i18n } = useTranslation()
  const [pending, setPending] = useState<PendingTurn | null>(null)
  const [failed, setFailed] = useState<FailedTurn | null>(null)
  // Read when the answer lands, which may be after the person moved to another conversation
  const open = useRef(openId)
  useEffect(() => {
    open.current = openId
  }, [openId])
  const busy = useRef(false)

  // The address moved (to the conversation just made, or elsewhere): a landed turn is done with
  const [seenId, setSeenId] = useState(openId)
  if (seenId !== openId) {
    setSeenId(openId)
    if (pending?.landed) {
      setPending(null)
    }
  }

  /** Sends words; `again` is the failed turn sent again, with its id and baseline. */
  const send = (raw: string, service?: string, again?: Turn) => {
    const text = raw.trim().slice(0, MESSAGE_MAX)
    if (text === "" || busy.current) {
      return
    }
    const turn: Turn = again ?? {
      conversationId: openId,
      text,
      turnId: crypto.randomUUID(),
      baseline: baselineOf(client, openId),
    }
    const until = Date.now() + TURN_HARD_CAP_MS
    busy.current = true
    setFailed(null)
    setPending({ ...turn, landed: false, steps: [] })
    // Answered: a new conversation's turn waits on the page until the address has moved
    const landIn = (conversation: Conversation) => {
      if (turn.conversationId === null && open.current === null) {
        setPending({ ...turn, landed: true, steps: [] })
        onCreated(conversation)
      } else {
        setPending(null)
      }
    }
    sendChatTurn(
      {
        conversationId: turn.conversationId,
        message: turn.text,
        service,
        locale: i18n.language.startsWith("en") ? "en" : "tr",
        turnId: turn.turnId,
      },
      (step) => {
        setPending((now) =>
          now === null || now.landed
            ? now
            : { ...now, steps: [...now.steps, step].slice(-MAX_STEPS) }
        )
      }
    )
      .then((answer) => {
        applyTurn(client, answer)
        landIn(answer.conversation)
      })
      .catch((error: unknown) => {
        // Sent before (the backend ran it once): what it answered is read, not an error
        const repeat = repeatedTurnOf(error)
        if (repeat === null) {
          throw error
        }
        return awaitRepeatedTurn(client, repeat, turn.baseline, until).then(landIn)
      })
      .catch((error: unknown) => {
        setPending(null)
        setFailed({ ...turn, error })
      })
      .finally(() => {
        busy.current = false
      })
  }

  const here = <T extends Turn>(turn: T | null): T | null =>
    turn && turn.conversationId === openId ? turn : null

  return {
    send,
    /** A turn is on its way, in whichever conversation. */
    waiting: pending !== null,
    /** The turn on its way in the open conversation. */
    pending: here(pending),
    /** The turn that failed in the open conversation. */
    failed: here(failed),
    retry: (service?: string) => {
      if (failed) {
        const { conversationId, text, turnId, baseline } = failed
        send(text, service, { conversationId, text, turnId, baseline })
      }
    },
    /** "Yeni sohbet" and the like: a failure left on the page is forgotten. */
    forget: () => {
      setFailed(null)
    },
  }
}
