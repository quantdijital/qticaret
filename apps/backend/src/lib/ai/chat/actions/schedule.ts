import type { AssistantLocale } from "../../assistant/tools/types"
import { REVERT_MIN_GAP_MS, SCHEDULE_HORIZON_MS, SCHEDULE_MIN_LEAD_MS } from "./types"
import type { ActionStatus } from "./types"

/**
 * A planned action's times (adr/0093 Ek "Planlı eylemler"): read from the
 * model's words (an ISO moment with its offset, or a wall-clock time in
 * the shop's zone), checked on the server (ahead of now by the least
 * lead, within the horizon, a return after its run) and written in the
 * person's words with the tense the action's state calls for.
 */

export const DEFAULT_ZONE = "Europe/Istanbul"

const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/
const WALL_CLOCK = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/

/** The zone's offset from UTC at that moment, in milliseconds (Turkey: +3 h all year). */
export function zoneOffsetMs(zone: string, at: Date): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((part) => part.type === "timeZoneName")?.value
  const match = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name ?? "")
  if (match === null) {
    return 0
  }
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? "0")
  return (match[1] === "-" ? -1 : 1) * minutes * 60_000
}

/** A moment as the model wrote it; null when it reads as none. */
export function momentOf(value: string, zone: string): Date | null {
  const text = value.trim()
  if (WITH_OFFSET.test(text)) {
    const time = Date.parse(text)
    return Number.isNaN(time) ? null : new Date(time)
  }
  const wall = WALL_CLOCK.exec(text)
  if (wall === null) {
    return null
  }
  const [year, month, day, hour, minute, second] = wall
    .slice(1, 7)
    .map((part: string | undefined) => Number(part ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  const utc = Date.UTC(year, month - 1, day, hour, minute, second)
  const back = new Date(utc)
  // 2026-02-30 25:00 is no moment: Date would roll it over
  if (
    back.getUTCMonth() !== month - 1 ||
    back.getUTCDate() !== day ||
    back.getUTCHours() !== hour ||
    back.getUTCMinutes() !== minute
  ) {
    return null
  }
  // The wall clock in the zone: its offset at about that moment (twice, across a change)
  const first = utc - zoneOffsetMs(zone, new Date(utc))
  return new Date(utc - zoneOffsetMs(zone, new Date(first)))
}

export interface PlannedTimes {
  run_at: Date | null
  revert_at: Date | null
}

/** What is wrong with the planned times, as the model's error code; null when they stand. */
export function scheduleProblem(
  times: PlannedTimes,
  allowed: { run: boolean; revert: boolean },
  now: Date
): string | null {
  const { run_at: run, revert_at: revert } = times
  if (run !== null && !allowed.run) {
    return "schedule_not_supported"
  }
  if (revert !== null && !allowed.revert) {
    return "revert_not_supported"
  }
  const earliest = now.getTime() + SCHEDULE_MIN_LEAD_MS
  const latest = now.getTime() + SCHEDULE_HORIZON_MS
  if (run !== null) {
    if (run.getTime() < earliest) {
      return "run_at_too_soon"
    }
    if (run.getTime() > latest) {
      return "run_at_too_far"
    }
  }
  if (revert !== null) {
    const after = (run?.getTime() ?? now.getTime()) + REVERT_MIN_GAP_MS
    if (revert.getTime() < Math.max(after, earliest)) {
      return "revert_at_before_run"
    }
    if (revert.getTime() > latest) {
      return "revert_at_too_far"
    }
  }
  return null
}

const HINTS: Readonly<Record<string, string>> = {
  time_invalid: 'Write the time as the shop\'s wall clock "YYYY-MM-DDTHH:mm".',
  schedule_not_supported: "This kind runs only on approval; leave run_at out.",
  revert_not_supported:
    "Only prices and publishing status can be put back by themselves; leave revert_at out.",
  run_at_too_soon: "At least 5 minutes from now; or leave run_at out to run on approval.",
  run_at_too_far: "At most 90 days ahead.",
  revert_at_before_run: "revert_at must be at least 5 minutes after run_at (or after now).",
  revert_at_too_far: "At most 90 days ahead.",
}

/** The model's times read and checked; an error code with its hint when they do not stand. */
export function plannedTimes(
  input: { run_at?: string | undefined; revert_at?: string | undefined },
  zone: string,
  allowed: { run: boolean; revert: boolean } | undefined,
  now: Date
): PlannedTimes | { error: string; hint: string } {
  const run = input.run_at === undefined ? null : momentOf(input.run_at, zone)
  const revert = input.revert_at === undefined ? null : momentOf(input.revert_at, zone)
  if (
    (input.run_at !== undefined && run === null) ||
    (input.revert_at !== undefined && revert === null)
  ) {
    return { error: "time_invalid", hint: HINTS["time_invalid"] ?? "" }
  }
  const problem = scheduleProblem(
    { run_at: run, revert_at: revert },
    allowed ?? { run: false, revert: false },
    now
  )
  return problem === null
    ? { run_at: run, revert_at: revert }
    : { error: problem, hint: HINTS[problem] ?? "" }
}

/** Turkish's locative after a time read aloud ("09:00'da", "13:40'ta"): its last number's sound. */
export function locativeOf(hour: number, minute: number): string {
  const last = minute === 0 ? hour : minute
  if (last === 0) {
    return "da"
  }
  const units = last % 10
  if (units !== 0) {
    return ["", "de", "de", "te", "te", "te", "da", "de", "de", "da"][units] ?? "de"
  }
  return { 10: "da", 20: "de", 30: "da", 40: "ta", 50: "de" }[last] ?? "da"
}

const LOCALE_TAG: Readonly<Record<AssistantLocale, string>> = { tr: "tr-TR", en: "en-GB" }

/** "Cuma 12 Aralık 09:00" (the year too when it is not this one), in the shop's zone. */
export function momentText(
  at: Date,
  zone: string,
  locale: AssistantLocale,
  now: Date
): { text: string; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    timeZone: zone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((each) => each.type === type)?.value ?? ""
  const thisYear = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric" }).format(now)
  const year = part("year") === thisYear ? "" : ` ${part("year")}`
  const hour = Number(part("hour"))
  const minute = Number(part("minute"))
  return {
    text: `${part("weekday")} ${part("day")} ${part("month")}${year} ${part("hour")}:${part("minute")}`,
    hour,
    minute,
  }
}

/**
 * Where a planned run stands: still ahead (proposed, planned, running),
 * made, never approved (`expired`), taken off (`cancelled`) or not made
 * (`failed`: refused at its time, missed, or failed mid-way).
 */
export type Phase = "ahead" | "ran" | "expired" | "cancelled" | "failed"

const RUN_WORDS: Readonly<Record<AssistantLocale, Readonly<Record<Phase, string>>>> = {
  tr: {
    ahead: "{when}'{loc} uygulanacak",
    ran: "{when}'{loc} uygulandı",
    expired: "{when} için önerilmişti; onaylanmadı",
    cancelled: "{when} için planlanmıştı; plan iptal edildi",
    failed: "{when} için planlanmıştı; uygulanamadı",
  },
  en: {
    ahead: "Runs on {when}",
    ran: "Ran on {when}",
    expired: "Was proposed for {when}; not approved",
    cancelled: "Was planned for {when}; the plan was cancelled",
    failed: "Was planned for {when}; it was not made",
  },
}

const NOW_WORDS: Readonly<Record<AssistantLocale, Readonly<Record<Phase, string>>>> = {
  tr: {
    ahead: "Onaylayınca hemen uygulanacak",
    ran: "Uygulandı",
    expired: "Onaylanmadı",
    cancelled: "İptal edildi",
    failed: "Uygulanamadı",
  },
  en: {
    ahead: "Runs as soon as you approve",
    ran: "Done",
    expired: "Not approved",
    cancelled: "Cancelled",
    failed: "Not made",
  },
}

/** The phase a state puts a planned run in. */
export function phaseOf(status: ActionStatus): Phase {
  switch (status) {
    case "proposed":
    case "scheduled":
    case "confirmed":
      return "ahead"
    case "expired":
    case "cancelled":
    case "failed":
      return status
    case "done":
    case "undoing":
    case "undone":
      return "ran"
  }
}

const REVERT_WORDS: Readonly<Record<AssistantLocale, Readonly<Record<"ahead" | "done", string>>>> =
  {
    tr: { ahead: "{when}'{loc} eski haline dönecek", done: "{when}'{loc} eski haline döndü" },
    en: { ahead: "Put back on {when}", done: "Was put back on {when}" },
  }

const fill = (text: string, when: ReturnType<typeof momentText>) =>
  text.replace("{when}", when.text).replace("{loc}", locativeOf(when.hour, when.minute))

/**
 * The card's line for its planned times, the tense following the state:
 * "Cuma 12 Aralık 09:00'da uygulanacak · Pazartesi 15 Aralık 09:00'da
 * eski haline dönecek"; null when nothing is planned.
 */
export function scheduleText(
  row: {
    status: ActionStatus
    run_at: Date | string | null
    revert_at: Date | string | null
    ran_at: Date | string | null
  },
  zone: string,
  locale: AssistantLocale,
  now: Date
): string | null {
  if (row.run_at === null && row.revert_at === null) {
    return null
  }
  const parts: string[] = []
  const phase = phaseOf(row.status)
  if (row.run_at !== null) {
    const at = phase === "ran" && row.ran_at !== null ? row.ran_at : row.run_at
    parts.push(fill(RUN_WORDS[locale][phase], momentText(new Date(at), zone, locale, now)))
  } else {
    parts.push(NOW_WORDS[locale][phase])
  }
  // A return is told while it may still come, and once made
  if (row.revert_at !== null && (phase === "ahead" || phase === "ran")) {
    const when = momentText(new Date(row.revert_at), zone, locale, now)
    parts.push(fill(REVERT_WORDS[locale][row.status === "undone" ? "done" : "ahead"], when))
  }
  return parts.join(" · ")
}
