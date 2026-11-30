import { useQuery } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SUPPORT_BODY_MAX } from "@qticaret/types/control-plane"
import { DetailDialog } from "@qticaret/admin-ui/patterns/detail-dialog"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { Button } from "@qticaret/admin-ui/ui/button"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { Textarea } from "@qticaret/admin-ui/ui/textarea"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { errorText } from "@/lib/errors"
import {
  STATE_TONE,
  numberOf,
  supportThreadQuery,
  useMarkSupportRead,
  useThreadAction,
} from "./api"
import type { SupportMessage, ThreadAction } from "./api"

const S = "supportDesk"

/** One message: the platform's on the left in a tinted box, the shop's on the right. */
function Message({ message }: { message: SupportMessage }) {
  const { t } = useTranslation()
  const staff = message.from === "staff"
  return (
    <li className={cn("flex flex-col gap-1", staff ? "items-start" : "items-end")}>
      <p className="text-xs text-muted-foreground">
        {staff ? t(`${S}.thread.fromStaff`, { name: message.author_name }) : message.author_name}
        {" · "}
        <time dateTime={message.created_at}>{formatDateTime(message.created_at)}</time>
      </p>
      {/* Plain text from both sides, drawn as text: never markup */}
      <p
        data-from={message.from}
        className={cn(
          "max-w-[90%] rounded-lg border px-3 py-2 text-sm break-words whitespace-pre-wrap",
          staff ? "bg-info-soft/60" : "bg-muted/50"
        )}
      >
        {message.body}
      </p>
    </li>
  )
}

/**
 * One request in the standard dialog (owner, Settings › Destek): the
 * messages oldest first, the answer box under them, closing or reopening
 * it in the footer. Opening it marks the platform's answers read (the
 * list's count and the bell follow). A closed request takes no answer
 * until it is reopened.
 */
export function ThreadDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation()
  const thread = useQuery({ ...supportThreadQuery(id ?? ""), enabled: id !== null })
  const action = useThreadAction(id ?? "")
  const read = useMarkSupportRead(id ?? "")
  const [reply, setReply] = useState("")
  const { guard, confirm } = useDiscardGuard(reply.trim() !== "")
  const marked = useRef<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const request = thread.data?.request
  const messages = thread.data?.messages
  const unread = request?.unread ?? 0

  // The answers read once per opening, only when there are some
  useEffect(() => {
    if (id !== null && unread > 0 && marked.current !== id) {
      marked.current = id
      read.mutate()
    }
  }, [id, unread, read])

  // The newest message in view
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [messages?.length])

  const close = () => {
    setReply("")
    marked.current = null
    onClose()
  }
  const run = (next: ThreadAction, done: string) => {
    action.mutate(next, {
      onSuccess: () => {
        toast.success(t(done))
        if (next.kind === "reply") {
          setReply("")
        }
      },
      onError: (failure) => {
        toast.error(errorText(t, failure))
      },
    })
  }
  const text = reply.trim()
  const closed = request?.state === "closed"
  const busy = action.isPending
  return (
    <>
      <DetailDialog
        open={id !== null}
        onOpenChange={(open) => {
          if (!open) {
            close()
          }
        }}
        onCloseRequest={(done) => {
          guard(done)
        }}
        size="lg"
        pane="fixed"
        title={request ? request.subject : t(`${S}.thread.loading`)}
        description={
          request ? (
            <span className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums">{numberOf(request)}</span>
              <span>{t(`${S}.categories.${request.category}`)}</span>
              <StatusBadge tone={STATE_TONE[request.state]}>
                {t(`${S}.states.${request.state}`)}
              </StatusBadge>
            </span>
          ) : undefined
        }
        footer={
          request ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="sm:mr-auto"
                disabled={busy}
                onClick={() => {
                  run(
                    closed ? { kind: "reopen" } : { kind: "close" },
                    closed ? `${S}.thread.reopened` : `${S}.thread.closed`
                  )
                }}
              >
                {t(closed ? `${S}.thread.reopen` : `${S}.thread.close`)}
              </Button>
              {closed ? null : (
                <Button
                  type="button"
                  disabled={busy || text === "" || text.length > SUPPORT_BODY_MAX}
                  onClick={() => {
                    run({ kind: "reply", body: text }, `${S}.thread.sent`)
                  }}
                >
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {t(`${S}.thread.send`)}
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        <DialogBody>
          {thread.isError ? (
            <ErrorState text={errorText(t, thread.error)} onRetry={() => void thread.refetch()} />
          ) : !messages ? (
            <LoadingRows rows={4} />
          ) : (
            <>
              <ol className="flex flex-col gap-4" aria-label={t(`${S}.thread.messages`)}>
                {messages.map((message) => (
                  <Message key={message.id} message={message} />
                ))}
              </ol>
              <div ref={end} />
              {closed ? (
                <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
                  {t(`${S}.thread.closedNote`)}
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  <label htmlFor="support-reply" className="text-sm font-medium">
                    {t(`${S}.thread.reply`)}
                  </label>
                  <Textarea
                    id="support-reply"
                    rows={4}
                    value={reply}
                    maxLength={SUPPORT_BODY_MAX}
                    placeholder={t(`${S}.thread.replyPlaceholder`)}
                    onChange={(event) => {
                      setReply(event.target.value)
                    }}
                  />
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t(`${S}.thread.counter`, { count: reply.length, max: SUPPORT_BODY_MAX })}
                  </p>
                </div>
              )}
            </>
          )}
        </DialogBody>
      </DetailDialog>
      {confirm}
    </>
  )
}
