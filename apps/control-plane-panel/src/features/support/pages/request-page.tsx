import { useQuery } from "@tanstack/react-query"
import { Link, getRouteApi } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { LeaveGuard } from "@qticaret/admin-ui/patterns/leave-guard"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { useMe } from "@/features/auth/api"
import {
  canAnswerSupport,
  supportThreadQuery,
  useCloseRequest,
  useMarkRead,
} from "@/features/support/api"
import { AssigneeSelect } from "@/features/support/components/assignee-select"
import { Composer } from "@/features/support/components/composer"
import { SupportStateBadge } from "@/features/support/components/state-badge"
import { ThreadMessages } from "@/features/support/components/thread-messages"
import { errorText } from "@/lib/errors"

const route = getRouteApi("/_app/support/$id")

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
 * One support request as a page of its own (adr/0061 Ek "Destek
 * talepleri"): its subject, number, shop, category, state and opening
 * date in the header, closing or reopening beside them; who opened it and
 * who has it over the conversation; the messages oldest first in a box of
 * their own that scrolls, internal notes marked as the shop never sees
 * them; a reply or a note under it, for those who answer. Opened, a
 * request the shop wrote on is marked read (once).
 */
export function RequestPage() {
  const { t } = useTranslation()
  const { id } = route.useParams()
  const { shop } = route.useSearch()
  const me = useMe()
  const editable = canAnswerSupport(me?.role)
  const thread = useQuery(supportThreadQuery(id))
  const read = useMarkRead(id)
  const status = useCloseRequest(id)
  const [typing, setTyping] = useState(false)
  const marked = useRef<string | null>(null)
  const request = thread.data?.request
  const box = useFollowNewest(thread.data?.messages.length)
  useEffect(() => {
    if (editable && request?.unread && marked.current !== id) {
      marked.current = id
      read.mutate()
    }
  }, [editable, id, request?.unread, read])
  const closed = request?.state === "closed"
  const move = (action: "close" | "reopen") => {
    status.mutate(action, {
      onSuccess: () => {
        setTyping(false)
        toast.success(t(`support.thread.${action}Done`))
      },
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    })
  }
  const back = shop
    ? { to: `/tenants/${shop}`, search: { part: "support" }, label: t("support.backToShop") }
    : { to: "/support", label: t("support.title") }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={back}
        title={request ? request.subject : t("common.loading")}
        badge={request ? <SupportStateBadge state={request.state} /> : undefined}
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
        action={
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
      />
      {thread.isError ? (
        <section className="rounded-lg border bg-card p-5 shadow-card">
          <ErrorState text={errorText(t, thread.error)} onRetry={() => void thread.refetch()} />
        </section>
      ) : (
        <section
          aria-label={t("support.thread.conversation")}
          className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card shadow-card"
        >
          {request ? (
            <div className="flex flex-col gap-2 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span>{t("support.thread.openedBy", { name: request.opened_by_name })}</span>
                <Link
                  to="/tenants/$id"
                  params={{ id: request.tenant.id }}
                  className="font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {request.tenant.name}
                </Link>
              </span>
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <span className="text-sm text-muted-foreground">
                  {t("support.thread.assignee")}
                </span>
                <AssigneeSelect request={request} editable={editable} />
              </div>
            </div>
          ) : null}
          <div
            ref={box}
            data-scroll-area="y"
            className="max-h-[max(18rem,calc(100dvh-24rem))] min-h-48 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5"
          >
            {thread.data ? (
              <ThreadMessages requestId={id} messages={thread.data.messages} />
            ) : (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-24 rounded-lg" />
                <Skeleton className="h-24 rounded-lg" />
              </div>
            )}
          </div>
          {!request || !editable ? null : closed ? (
            <p className="border-t bg-muted/40 px-4 py-3 text-sm text-muted-foreground sm:px-5">
              {t("support.thread.closedHint")}
            </p>
          ) : (
            <Composer id={id} onTyping={setTyping} />
          )}
        </section>
      )}
      <LeaveGuard when={typing} />
    </div>
  )
}
