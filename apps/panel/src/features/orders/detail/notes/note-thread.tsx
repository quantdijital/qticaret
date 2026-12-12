import { Send, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { formatDateTime, formatTime } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { OrderNote } from "@/features/orders/api/notes"
import { initialsOf, threadOf } from "./note-runs"

const N = "orders.notes"

/** A note on screen: the server's, or one just written and still on its way. */
export type ShownNote = Omit<OrderNote, "created_at"> & {
  /** Null for an imported note that came without a time. */
  created_at: string | null
  /** `sending` until the server has it; `failed` when it did not take it. */
  local?: "sending" | "failed"
}

/** Whether the note went to the customer, under its bubble: words, not a colour. */
function SentLabel({ state }: { state: OrderNote["sent_to_customer"] }) {
  const { t } = useTranslation()
  if (!state) {
    return null
  }
  const went = state === "sent" || state === "pending"
  return (
    <span className="flex items-center gap-1">
      <Send aria-hidden="true" className="size-3" />
      {t(went ? `${N}.badgeSent` : `${N}.badgeNotSent`)}
    </span>
  )
}

function Bubble({
  note,
  mine,
  onRemove,
  onRetry,
}: {
  note: ShownNote
  mine: boolean
  onRemove: (id: string) => void
  onRetry: (note: ShownNote) => void
}) {
  const { t } = useTranslation()
  return (
    <li className={cn("group/note flex flex-col gap-1", mine ? "items-end" : "items-start")}>
      <div className={cn("flex max-w-[85%] items-center gap-1", mine && "flex-row-reverse")}>
        <p
          title={note.created_at === null ? undefined : formatDateTime(note.created_at)}
          className={cn(
            "min-w-0 rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap",
            mine ? "rounded-br-md bg-muted" : "rounded-bl-md border bg-background",
            note.local === "sending" && "opacity-60"
          )}
        >
          {note.body}
        </p>
        {note.deletable && note.local === undefined ? (
          <button
            type="button"
            aria-label={t(`${N}.remove`)}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity group-hover/note:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring [@media(hover:none)]:opacity-100"
            onClick={() => {
              onRemove(note.id)
            }}
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
          </button>
        ) : null}
      </div>
      {note.local === "failed" ? (
        <span role="alert" className="flex items-center gap-2 text-xs text-destructive-text">
          {t(`${N}.failed`)}
          <button
            type="button"
            className="font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => {
              onRetry(note)
            }}
          >
            {t(`${N}.retry`)}
          </button>
        </span>
      ) : note.sent_to_customer ? (
        <span className="text-xs text-muted-foreground">
          <SentLabel state={note.sent_to_customer} />
        </span>
      ) : null}
    </li>
  )
}

/**
 * The notes as a small chat: the signed-in member's own on the right,
 * the others' on the left under their name and initials; a person's
 * notes minutes apart share one name and one time; a day's heading where
 * the thread crosses days.
 */
export function NoteThread({
  notes,
  meId,
  onRemove,
  onRetry,
  ownName = false,
}: {
  notes: ShownNote[]
  meId: string | undefined
  onRemove: (id: string) => void
  onRetry: (note: ShownNote) => void
  /** Names the member's own runs too (an archive's notes are all the shop's: "Mağaza"). */
  ownName?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-4">
      {threadOf(notes).map((day, dayIndex) => (
        <section
          key={`${day.label ?? "day"}-${String(dayIndex)}`}
          aria-label={day.label ?? undefined}
          className="flex flex-col gap-4"
        >
          {day.label === null ? null : (
            <h4 className="text-center text-xs font-medium text-muted-foreground">{day.label}</h4>
          )}
          {day.runs.map((run) => {
            const first = run.notes[0]
            const last = run.notes.at(-1)
            if (first === undefined || last === undefined) {
              return null
            }
            const mine = run.authorId !== null && run.authorId === meId
            const name = first.author
              ? first.author.name || t(`${N}.unnamed`)
              : t(`${N}.formerMember`)
            return (
              <div key={first.id} className={cn("flex gap-2", mine && "justify-end")}>
                {mine ? null : (
                  <span
                    aria-hidden="true"
                    className="mt-5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground"
                  >
                    {initialsOf(name)}
                  </span>
                )}
                <div className={cn("flex min-w-0 flex-1 flex-col gap-1", mine && "items-end")}>
                  {mine && !ownName ? null : (
                    <span className="px-1 text-xs font-medium text-foreground">{name}</span>
                  )}
                  <ul className={cn("flex w-full flex-col gap-1", mine && "items-end")}>
                    {run.notes.map((note) => (
                      <Bubble
                        key={note.id}
                        note={note}
                        mine={mine}
                        onRemove={onRemove}
                        onRetry={onRetry}
                      />
                    ))}
                  </ul>
                  {last.created_at === null ? null : (
                    <time
                      dateTime={last.created_at}
                      className="px-1 text-[11px] text-muted-foreground tabular-nums"
                    >
                      {last.local === "sending" ? t(`${N}.sending`) : formatTime(last.created_at)}
                    </time>
                  )}
                </div>
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}
