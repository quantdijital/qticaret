import { useQuery } from "@tanstack/react-query"
import type { TFunction } from "i18next"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { AsyncBody } from "@/components/patterns/async-body"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { useCurrentUser } from "@/features/auth/api/me"
import { useCan, useStaff } from "@/features/auth/api/staff"
import { orderNotesQuery, useAddOrderNote, useRemoveOrderNote } from "@/features/orders/api/notes"
import type { NewOrderNote, NoteSendOutcome } from "@/features/orders/api/notes"
import { errorText } from "@/lib/errors"
import { NoteComposer } from "./notes/note-composer"
import { NoteThread } from "./notes/note-thread"
import type { ShownNote } from "./notes/note-thread"

const N = "orders.notes"

/** The note is saved; how its e-mail went, in words: sent, or why it did not go. */
function announceSend(t: TFunction, sent: NoteSendOutcome) {
  if (sent === "sent" || sent === "duplicate") {
    toast.success(t(`${N}.sent`))
    return
  }
  const reason =
    sent === "template_off"
      ? "templateOff"
      : sent === "failed"
        ? "failed"
        : sent === "not_sent"
          ? "noAddress"
          : "other"
  toast.warning(t(`${N}.notSent.${reason}`))
}

/** A note written here, shown before the server has it. */
interface Pending {
  note: ShownNote
  draft: NewOrderNote
}

/**
 * The team's notes on the order (F12.8) as a comment feed: oldest at the
 * top, newest at the foot by the box, the thread scrolling inside the
 * card. The shopper never sees them unless "Müşteriye gönder" e-mails
 * one. Staff who act on orders write; a note's author or the owner
 * removes it.
 */
export function NotesCard({ orderId }: { orderId: string }) {
  const { t } = useTranslation()
  const query = useQuery(orderNotesQuery(orderId))
  const mayWrite = useCan("orders")
  const me = useStaff()
  const user = useCurrentUser()
  const myName = [user?.first_name, user?.last_name].filter(Boolean).join(" ")
  const add = useAddOrderNote(orderId)
  const remove = useRemoveOrderNote(orderId)
  const [removing, setRemoving] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending[]>([])
  const counter = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)

  const shown: ShownNote[] = [...(query.data?.notes ?? []), ...pending.map((each) => each.note)]
  // The newest at the foot, in sight: on opening and whenever one is added
  useEffect(() => {
    const box = scroller.current
    if (box !== null) {
      box.scrollTop = box.scrollHeight
    }
  }, [shown.length])

  const send = (draft: NewOrderNote, id?: string) => {
    counter.current += 1
    const localId = id ?? `local-${String(counter.current)}`
    const note: ShownNote = {
      id: localId,
      body: draft.body,
      created_at: new Date().toISOString(),
      author: me ? { id: me.user_id, name: myName } : null,
      deletable: false,
      local: "sending",
    }
    setPending((list) => [...list.filter((each) => each.note.id !== localId), { note, draft }])
    // Each note its own promise: two sent quickly both settle (mutate's callbacks hear the last only)
    add.mutateAsync(draft).then(
      (answer) => {
        // The list has been fetched again by now: the server's own note replaces this one
        setPending((list) => list.filter((each) => each.note.id !== localId))
        if (draft.notifyCustomer) {
          announceSend(t, answer.sent ?? null)
        }
      },
      (failure: unknown) => {
        setPending((list) =>
          list.map((each) =>
            each.note.id === localId ? { ...each, note: { ...each.note, local: "failed" } } : each
          )
        )
        toast.error(errorText(t, failure))
      }
    )
  }

  return (
    <SectionCard title={t(`${N}.title`)} description={t(`${N}.text`)} flush>
      <AsyncBody query={query} skeleton={<Skeleton className="mx-5 mb-5 h-20" />}>
        {() =>
          shown.length === 0 ? (
            <p className="px-5 pt-1 pb-4 text-sm text-muted-foreground">{t(`${N}.empty`)}</p>
          ) : (
            <div ref={scroller} className="max-h-[420px] overflow-y-auto px-5 pt-1 pb-4">
              <NoteThread
                notes={shown}
                onRemove={setRemoving}
                onRetry={(note) => {
                  const again = pending.find((each) => each.note.id === note.id)
                  if (again) {
                    send(again.draft, note.id)
                  }
                }}
              />
            </div>
          )
        }
      </AsyncBody>
      {mayWrite ? (
        <div className="mt-auto px-4 pb-4">
          <NoteComposer
            onAdd={(draft) => {
              send(draft)
            }}
          />
        </div>
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null)
          }
        }}
        title={t(`${N}.removeTitle`)}
        description={t(`${N}.removeText`)}
        confirmLabel={t(`${N}.remove`)}
        destructive
        onConfirm={() => {
          if (removing) {
            remove.mutate(removing, {
              onSuccess: () => toast.success(t(`${N}.removed`)),
              onError: (failure) => toast.error(errorText(t, failure)),
            })
          }
          setRemoving(null)
        }}
      />
    </SectionCard>
  )
}
