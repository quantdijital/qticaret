import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { DetailDialog } from "@qticaret/admin-ui/patterns/detail-dialog"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { Button } from "@qticaret/admin-ui/ui/button"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { useMe } from "@/features/auth/api"
import {
  canAnswerSupport,
  supportAssigneesQuery,
  supportThreadQuery,
  useAssign,
  useCloseRequest,
  useMarkRead,
} from "@/features/support/api"
import type { SupportRow } from "@/features/support/api"
import { Composer } from "@/features/support/components/composer"
import { SupportStateBadge } from "@/features/support/components/state-badge"
import { ThreadMessages } from "@/features/support/components/thread-messages"
import { errorText } from "@/lib/errors"

// Radix's Select takes no empty value: "nobody" is this
const NOBODY = "none"

/** Who the request is with: a choice for those who answer, its name for the others. */
function Assignee({ request, editable }: { request: SupportRow; editable: boolean }) {
  const { t } = useTranslation()
  const people = useQuery({ ...supportAssigneesQuery(), enabled: editable })
  const assign = useAssign(request.id)
  if (!editable) {
    return <span className="text-sm">{request.assignee?.name ?? t("support.thread.nobody")}</span>
  }
  // The one assigned stays offered even when no longer on the list
  const options = [...(people.data?.assignees ?? [])]
  if (request.assignee && !options.some((each) => each.id === request.assignee?.id)) {
    options.push(request.assignee)
  }
  return (
    <Select
      value={request.assignee?.id ?? NOBODY}
      disabled={assign.isPending}
      onValueChange={(next) => {
        assign.mutate(next === NOBODY ? null : next, {
          onSuccess: () => {
            toast.success(t("support.thread.assigned"))
          },
          onError: (error) => {
            toast.error(errorText(t, error))
          },
        })
      }}
    >
      <SelectTrigger aria-label={t("support.thread.assignee")} className="w-full sm:w-56">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NOBODY}>{t("support.thread.nobody")}</SelectItem>
        {options.map((person) => (
          <SelectItem key={person.id} value={person.id}>
            {person.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * One request in the standard dialog (adr/0061 Ek "Destek talepleri"):
 * the shop, its category and state, who has it; the messages oldest first,
 * internal notes marked as the shop never sees them; a reply or a note,
 * and closing or reopening, for those who answer. Opened, a request the
 * shop wrote on is marked read (once).
 */
export function ThreadDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation()
  const me = useMe()
  const editable = canAnswerSupport(me?.role)
  const thread = useQuery(supportThreadQuery(id))
  const read = useMarkRead(id)
  const status = useCloseRequest(id)
  const [typing, setTyping] = useState(false)
  const { guard, confirm } = useDiscardGuard(typing)
  const marked = useRef(false)
  const request = thread.data?.request
  useEffect(() => {
    if (editable && request?.unread && !marked.current) {
      marked.current = true
      read.mutate()
    }
  }, [editable, request?.unread, read])
  const closed = request?.state === "closed"
  const move = (action: "close" | "reopen") => {
    status.mutate(action, {
      onSuccess: () => {
        toast.success(t(`support.thread.${action}Done`))
      },
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    })
  }
  return (
    <>
      <DetailDialog
        open
        onOpenChange={(open) => {
          if (!open) {
            onClose()
          }
        }}
        onCloseRequest={(close) => {
          guard(close)
        }}
        size="lg"
        pane="fixed"
        title={request ? request.subject : t("common.loading")}
        description={
          request
            ? t("support.thread.line", {
                number: request.number,
                shop: request.tenant.name,
                category: t(`support.categories.${request.category}`),
                date: formatDateTime(request.created_at),
              })
            : undefined
        }
        headerAction={request ? <SupportStateBadge state={request.state} /> : undefined}
        footer={
          request && editable ? (
            <Button
              variant="outline"
              disabled={status.isPending}
              onClick={() => {
                move(closed ? "reopen" : "close")
              }}
            >
              {t(closed ? "support.thread.reopen" : "support.thread.close")}
            </Button>
          ) : undefined
        }
      >
        <DialogBody>
          {thread.isError ? (
            <ErrorState text={errorText(t, thread.error)} onRetry={() => void thread.refetch()} />
          ) : !thread.data || !request ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-10 rounded-md" />
              <Skeleton className="h-24 rounded-lg" />
              <Skeleton className="h-24 rounded-lg" />
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm text-muted-foreground">
                  {t("support.thread.openedBy", { name: request.opened_by_name })}
                </span>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                  <span className="text-sm text-muted-foreground">
                    {t("support.thread.assignee")}
                  </span>
                  <Assignee request={request} editable={editable} />
                </div>
              </div>
              <ThreadMessages messages={thread.data.messages} />
              {!editable ? null : closed ? (
                <p className="rounded-lg border px-4 py-3 text-sm text-muted-foreground">
                  {t("support.thread.closedHint")}
                </p>
              ) : (
                <Composer id={id} onTyping={setTyping} />
              )}
            </div>
          )}
        </DialogBody>
      </DetailDialog>
      {confirm}
    </>
  )
}
