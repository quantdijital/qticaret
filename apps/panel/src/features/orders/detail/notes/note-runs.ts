import { formatDay } from "@qticaret/admin-ui/lib/format"

/*
 * The notes as a feed reads them: a day's heading where the day
 * changes (only when the thread spans more than one), and a person's
 * notes a few minutes apart in one run (one name, one avatar, one time).
 */

/** Notes closer than this, by the same person, stand in one run. */
export const RUN_GAP_MS = 5 * 60_000

export interface ThreadNote {
  id: string
  body: string
  /** Null for an imported note that came without a time: it joins the day before it. */
  created_at: string | null
  author: { id: string; name: string } | null
  /** A machine's line (a payment notice, a status change): a row of its own, never in a run. */
  system?: boolean
}

export interface Run<T extends ThreadNote> {
  /** The author's id; null for a member who left the team. */
  authorId: string | null
  notes: T[]
}

export interface Day<T extends ThreadNote> {
  /** "Bugün", "Dün", a weekday or a date; null when the thread has one day only. */
  label: string | null
  runs: Run<T>[]
}

export function threadOf<T extends ThreadNote>(notes: T[], now: Date = new Date()): Day<T>[] {
  const days: { label: string; runs: Run<T>[] }[] = []
  for (const note of notes) {
    const label =
      note.created_at === null ? (days.at(-1)?.label ?? "") : formatDay(note.created_at, now)
    let day = days.at(-1)
    if (day?.label !== label) {
      day = { label, runs: [] }
      days.push(day)
    }
    const authorId = note.author?.id ?? null
    const run = day.runs.at(-1)
    const last = run?.notes.at(-1)
    if (
      run !== undefined &&
      last !== undefined &&
      run.authorId === authorId &&
      note.system !== true &&
      last.system !== true &&
      (note.created_at === null ||
        last.created_at === null ||
        Date.parse(note.created_at) - Date.parse(last.created_at) <= RUN_GAP_MS)
    ) {
      run.notes.push(note)
    } else {
      day.runs.push({ authorId, notes: [note] })
    }
  }
  return days.map((day) => ({
    label: days.length > 1 && day.label !== "" ? day.label : null,
    runs: day.runs,
  }))
}

/** "Elif Kaya" → "EK"; one word → its first two letters. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean)
  const letters =
    words.length > 1
      ? [words[0]?.charAt(0), words.at(-1)?.charAt(0)]
      : [words[0]?.charAt(0), words[0]?.charAt(1)]
  return letters.join("").toLocaleUpperCase("tr-TR")
}
