import { Activity, ChevronRight, Send, Store, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { formatDateTime, formatTime } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { OrderNote } from "@/features/orders/api/notes"
import { initialsOf, threadOf } from "./note-runs"
import type { Run } from "./note-runs"

const N = "orders.notes"

/** A note on screen: the server's, an imported one, or one just written and on its way. */
export type ShownNote = Omit<OrderNote, "created_at"> & {
  /** Null for an imported note that came without a time. */
  created_at: string | null
  /** The shop itself wrote it (an imported order's notes): a store mark, not initials. */
  shop?: boolean
  /** A machine's line (payment notice, status change): one quiet row, opened on a click. */
  system?: boolean
  /** `sending` until the server has it; `failed` when it did not take it. */
  local?: "sending" | "failed"
}

/** "Müşteriye gönderildi" beside the time: words, not a colour. */
function SentLabel({ state }: { state: OrderNote["sent_to_customer"] }) {
  const { t } = useTranslation()
  if (!state) {
    return null
  }
  const went = state === "sent" || state === "pending"
  return (
    <span className="inline-flex items-center gap-1">
      <Send aria-hidden="true" className="size-3" />
      {t(went ? `${N}.badgeSent` : `${N}.badgeNotSent`)}
    </span>
  )
}

function Avatar({ note, name }: { note: ShownNote; name: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground"
    >
      {note.shop ? <Store className="size-3.5" /> : initialsOf(name)}
    </span>
  )
}

const LINK =
  "font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"

/** One note's words in a run, with its delete on hover and its sending state. */
function Body({
  note,
  onRemove,
  onRetry,
}: {
  note: ShownNote
  onRemove: (id: string) => void
  onRetry: (note: ShownNote) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="group/note flex items-start gap-2">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p
          title={note.created_at === null ? undefined : formatDateTime(note.created_at)}
          className={cn(
            "text-sm leading-relaxed break-words whitespace-pre-wrap",
            note.local === "sending" && "text-muted-foreground"
          )}
        >
          {note.body}
        </p>
        {note.local === "failed" ? (
          <span role="alert" className="flex items-center gap-2 text-xs text-destructive-text">
            {t(`${N}.failed`)}
            <button
              type="button"
              className={LINK}
              onClick={() => {
                onRetry(note)
              }}
            >
              {t(`${N}.retry`)}
            </button>
          </span>
        ) : null}
      </div>
      {note.deletable && note.local === undefined ? (
        <button
          type="button"
          aria-label={t(`${N}.remove`)}
          className="-mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity group-hover/note:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring [@media(hover:none)]:opacity-100"
          onClick={() => {
            onRemove(note.id)
          }}
        >
          <Trash2 aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}

/** A person's notes minutes apart: avatar, "Ad · 14:32", then each note's words. */
function PersonRun({
  run,
  onRemove,
  onRetry,
}: {
  run: Run<ShownNote>
  onRemove: (id: string) => void
  onRetry: (note: ShownNote) => void
}) {
  const { t } = useTranslation()
  const first = run.notes[0]
  if (first === undefined) {
    return null
  }
  const name = first.author ? first.author.name || t(`${N}.unnamed`) : t(`${N}.formerMember`)
  const sent = run.notes.find((note) => note.sent_to_customer)?.sent_to_customer ?? null
  return (
    <div className="flex gap-3">
      <Avatar note={first} name={name} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
          <span className="text-sm font-medium text-foreground">{name}</span>
          {first.created_at === null ? null : (
            <>
              <span aria-hidden="true">·</span>
              <time dateTime={first.created_at} className="tabular-nums">
                {first.local === "sending" ? t(`${N}.sending`) : formatTime(first.created_at)}
              </time>
            </>
          )}
          {sent ? (
            <>
              <span aria-hidden="true">·</span>
              <SentLabel state={sent} />
            </>
          ) : null}
        </p>
        {run.notes.map((note) => (
          <Body key={note.id} note={note} onRemove={onRemove} onRetry={onRetry} />
        ))}
      </div>
    </div>
  )
}

/** A machine's line: a quiet row with its first line; a click shows all of it. */
function SystemRow({ note }: { note: ShownNote }) {
  const [open, setOpen] = useState(false)
  // A provider's notice spaces its lines with empty ones: read close together
  const [head = "", ...rest] = note.body.replace(/\n\s*\n/g, "\n").split("\n")
  const more = rest.join("\n").trim() !== "" || head.length > 50
  return (
    <div className="flex gap-3 text-xs text-muted-foreground">
      <span className="flex size-6 shrink-0 items-center justify-center" aria-hidden="true">
        <Activity className="size-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
        <button
          type="button"
          disabled={!more}
          aria-expanded={more ? open : undefined}
          className="group/row flex min-w-0 items-baseline gap-1.5 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-ring enabled:hover:text-foreground"
          onClick={() => {
            setOpen((now) => !now)
          }}
        >
          <span className={cn("min-w-0 flex-1", open ? "break-words" : "truncate")}>{head}</span>
          {note.created_at === null ? null : (
            <time dateTime={note.created_at} className="shrink-0 tabular-nums">
              {formatTime(note.created_at)}
            </time>
          )}
          {/* Held even where there is nothing more: the times stand in one column */}
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-3 shrink-0 self-center transition-transform",
              open && "rotate-90",
              !more && "invisible"
            )}
          />
        </button>
        {open && rest.length > 0 ? (
          <p className="break-words whitespace-pre-wrap">{rest.join("\n").trim()}</p>
        ) : null}
        {note.sent_to_customer ? <SentLabel state={note.sent_to_customer} /> : null}
      </div>
    </div>
  )
}

/**
 * The notes as a comment feed (as Linear's, GitHub's and Shopify's
 * timelines read): everything to the left, a person's avatar and "Ad ·
 * 14:32" over their words, their notes minutes apart under one header; a
 * machine's lines as quiet rows; a day's heading where the feed crosses days.
 */
export function NoteThread({
  notes,
  onRemove = () => undefined,
  onRetry = () => undefined,
}: {
  notes: ShownNote[]
  onRemove?: (id: string) => void
  onRetry?: (note: ShownNote) => void
}) {
  return (
    <div className="flex flex-col gap-5">
      {threadOf(notes).map((day, dayIndex) => (
        <section
          key={`${day.label ?? "day"}-${String(dayIndex)}`}
          aria-label={day.label ?? undefined}
          className="flex flex-col gap-3"
        >
          {day.label === null ? null : (
            <h4 className="text-xs font-medium text-muted-foreground">{day.label}</h4>
          )}
          {day.runs.map((run) => {
            const first = run.notes[0]
            if (first === undefined) {
              return null
            }
            return first.system ? (
              <SystemRow key={first.id} note={first} />
            ) : (
              <PersonRun key={first.id} run={run} onRemove={onRemove} onRetry={onRetry} />
            )
          })}
        </section>
      ))}
    </div>
  )
}
