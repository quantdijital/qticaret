import { useQuery } from "@tanstack/react-query"
import { getRouteApi } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { errorText } from "@/lib/errors"
import {
  STATE_TONE,
  numberOf,
  supportThreadQuery,
  useMarkSupportRead,
  useThreadAction,
} from "./api"
import type { ThreadAction } from "./api"
import { ReplyComposer } from "./reply-composer"
import { useSupportImages } from "./use-support-images"
import { ThreadMessages } from "./thread-messages"

const S = "supportDesk"
const route = getRouteApi("/_auth/settings/support/$id")

/** The thread's scroll box follows the newest message, the page itself stays where it is. */
function useFollowNewest(count: number | undefined) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (el && count !== undefined) {
      el.scrollTop = el.scrollHeight
    }
  }, [count])
  return box
}

/**
 * One support request as a page of its own (owner, Settings › Destek ›
 * Talep; adr/0061 Ek "Destek talepleri"): its subject, number, category,
 * state and opening date in the header, closing or reopening it beside
 * them; the messages oldest first in a box of their own that scrolls, and
 * the answer box (text and up to five images) under it. Opening it marks the platform's answers read
 * (the list's count and the bell follow). A closed request takes no
 * answer until it is reopened.
 */
export function SupportRequestPage() {
  const { t } = useTranslation()
  const { id } = route.useParams()
  const thread = useQuery(supportThreadQuery(id))
  const action = useThreadAction(id)
  const read = useMarkSupportRead(id)
  const [reply, setReply] = useState("")
  const images = useSupportImages()
  const marked = useRef<string | null>(null)
  const request = thread.data?.request
  const messages = thread.data?.messages
  const box = useFollowNewest(messages?.length)
  const unread = request?.unread ?? 0

  // The answers read once per request opened, only when there are some
  useEffect(() => {
    if (unread > 0 && marked.current !== id) {
      marked.current = id
      read.mutate()
    }
  }, [id, unread, read])

  const run = (next: ThreadAction, done: string) => {
    action.mutate(next, {
      onSuccess: () => {
        toast.success(t(done))
        if (next.kind === "reply") {
          setReply("")
          images.clear()
        }
      },
      onError: (failure) => {
        toast.error(errorText(t, failure))
      },
    })
  }
  const closed = request?.state === "closed"
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ to: "/settings/support", label: t(`${S}.title`) }}
        title={request ? request.subject : t(`${S}.thread.loading`)}
        badge={
          request ? (
            <StatusBadge tone={STATE_TONE[request.state]}>
              {t(`${S}.states.${request.state}`)}
            </StatusBadge>
          ) : undefined
        }
        description={
          request
            ? t(`${S}.thread.line`, {
                number: numberOf(request),
                category: t(`${S}.categories.${request.category}`),
                date: formatDateTime(request.created_at),
              })
            : undefined
        }
        action={
          request ? (
            <Button
              type="button"
              variant="outline"
              disabled={action.isPending}
              onClick={() => {
                run(
                  closed ? { kind: "reopen" } : { kind: "close" },
                  closed ? `${S}.thread.reopened` : `${S}.thread.closed`
                )
              }}
            >
              {t(closed ? `${S}.thread.reopen` : `${S}.thread.close`)}
            </Button>
          ) : undefined
        }
      />
      {thread.isError ? (
        <section className="rounded-lg border bg-card p-5 shadow-card">
          <ErrorState text={errorText(t, thread.error)} onRetry={() => void thread.refetch()} />
        </section>
      ) : (
        <section
          aria-label={t(`${S}.thread.conversation`)}
          className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card shadow-card"
        >
          <div
            ref={box}
            data-scroll-area="y"
            className="max-h-[max(18rem,calc(100dvh-22rem))] min-h-48 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5"
          >
            {messages ? (
              <ThreadMessages requestId={id} messages={messages} />
            ) : (
              <LoadingRows rows={4} />
            )}
          </div>
          {!request ? null : closed ? (
            <p className="border-t bg-muted/40 px-4 py-3 text-sm text-muted-foreground sm:px-5">
              {t(`${S}.thread.closedNote`)}
            </p>
          ) : (
            <div className="border-t px-4 py-3 sm:px-5">
              <ReplyComposer
                value={reply}
                onChange={setReply}
                sending={action.isPending}
                images={images}
                onSend={() => {
                  run(
                    { kind: "reply", body: reply.trim(), attachment_ids: images.ids },
                    `${S}.thread.sent`
                  )
                }}
              />
            </div>
          )}
        </section>
      )}
      <LeaveGuard when={reply.trim() !== "" || images.drafts.length > 0} />
    </div>
  )
}
