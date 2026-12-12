import { describe, expect, it } from "vitest"
import { initialsOf, threadOf } from "./note-runs"

const NOW = new Date("2026-10-31T12:00:00Z")
const elif = { id: "user_2", name: "Elif Kaya" }
const can = { id: "user_1", name: "Can" }

const note = (id: string, at: string, author: typeof elif | null) => ({
  id,
  body: id,
  created_at: at,
  author,
})

describe("a notes thread", () => {
  it("keeps one person's notes minutes apart in one run, and starts another after a gap or another person", () => {
    const [day, ...more] = threadOf(
      [
        note("a", "2026-10-31T08:00:00Z", elif),
        note("b", "2026-10-31T08:03:00Z", elif),
        note("c", "2026-10-31T08:20:00Z", elif),
        note("d", "2026-10-31T08:21:00Z", can),
        note("e", "2026-10-31T08:22:00Z", null),
      ],
      NOW
    )
    expect(more).toEqual([])
    // One day only: no heading
    expect(day?.label).toBeNull()
    expect(day?.runs.map((run) => run.notes.map((each) => each.id))).toEqual([
      ["a", "b"],
      ["c"],
      ["d"],
      ["e"],
    ])
  })

  it("heads each day when the thread crosses days, and never runs across them", () => {
    const days = threadOf(
      [note("a", "2026-10-30T20:58:00Z", elif), note("b", "2026-10-30T21:01:00Z", elif)],
      NOW
    )
    // 23:58 and 00:01 in Turkey: two days
    expect(days.map((day) => day.label)).toEqual(["Dün", "Bugün"])
  })

  it("puts a note without a time with the one before it, in its day", () => {
    const days = threadOf(
      [
        note("a", "2026-10-30T08:00:00Z", elif),
        { ...note("b", "", elif), created_at: null },
        note("c", "2026-10-31T08:00:00Z", elif),
      ],
      NOW
    )
    expect(days.map((day) => day.label)).toEqual(["Dün", "Bugün"])
    expect(days[0]?.runs.map((run) => run.notes.map((each) => each.id))).toEqual([["a", "b"]])
  })

  it("makes initials", () => {
    expect(initialsOf("Elif Kaya")).toBe("EK")
    expect(initialsOf("ilker")).toBe("İL")
    expect(initialsOf("Ali Can Öz")).toBe("AÖ")
  })
})
