import { actionBlockOf } from "../block"
import type { ActionRow } from "../block"
import {
  locativeOf,
  momentOf,
  phaseOf,
  plannedTimes,
  scheduleProblem,
  scheduleText,
} from "../schedule"
import { pastRows, pastSummary, tensed } from "../tense"
import { SCHEDULE_HORIZON_MS, SCHEDULE_MIN_LEAD_MS } from "../types"

/**
 * adr/0093 Ek "Planlı eylemler": a planned time read from the model's
 * words in the shop's zone, checked on the server (lead, horizon, a
 * return after its run), and the card's words in the tense its state
 * calls for.
 */

const MINUTE = 60_000
const ZONE = "Europe/Istanbul"
const now = new Date("2026-12-03T07:00:00Z")
const at = (minutes: number) => new Date(now.getTime() + minutes * MINUTE)
const ALL = { run: true, revert: true }

describe("a planned time as the model wrote it", () => {
  it("reads the shop's wall clock in its zone, and a moment with its offset as written", () => {
    expect(momentOf("2026-12-12T09:00", ZONE)?.toISOString()).toBe("2026-12-12T06:00:00.000Z")
    expect(momentOf("2026-12-12 09:30:00", ZONE)?.toISOString()).toBe("2026-12-12T06:30:00.000Z")
    expect(momentOf("2026-12-12T09:00:00+03:00", ZONE)?.toISOString()).toBe(
      "2026-12-12T06:00:00.000Z"
    )
    expect(momentOf("2026-12-12T09:00:00Z", ZONE)?.toISOString()).toBe("2026-12-12T09:00:00.000Z")
  })

  it("reads no moment from a day that does not exist or from words", () => {
    expect(momentOf("2026-02-30T10:00", ZONE)).toBeNull()
    expect(momentOf("2026-12-12T25:00", ZONE)).toBeNull()
    expect(momentOf("yarın sabah", ZONE)).toBeNull()
    expect(momentOf("2026-12-12", ZONE)).toBeNull()
  })
})

describe("the server's checks on a planned time", () => {
  it("wants a run at least the lead ahead and within the horizon", () => {
    const lead = SCHEDULE_MIN_LEAD_MS / MINUTE
    expect(scheduleProblem({ run_at: at(lead - 1), revert_at: null }, ALL, now)).toBe(
      "run_at_too_soon"
    )
    expect(scheduleProblem({ run_at: at(-60), revert_at: null }, ALL, now)).toBe("run_at_too_soon")
    expect(scheduleProblem({ run_at: at(lead), revert_at: null }, ALL, now)).toBeNull()
    const horizon = SCHEDULE_HORIZON_MS / MINUTE
    expect(scheduleProblem({ run_at: at(horizon + 1), revert_at: null }, ALL, now)).toBe(
      "run_at_too_far"
    )
  })

  it("wants a return after its run (or after now) and within the horizon", () => {
    expect(scheduleProblem({ run_at: at(60), revert_at: at(62) }, ALL, now)).toBe(
      "revert_at_before_run"
    )
    expect(scheduleProblem({ run_at: at(60), revert_at: at(30) }, ALL, now)).toBe(
      "revert_at_before_run"
    )
    expect(scheduleProblem({ run_at: at(60), revert_at: at(65) }, ALL, now)).toBeNull()
    // A return alone: the change runs on approval, the return at least the lead from now
    expect(scheduleProblem({ run_at: null, revert_at: at(3) }, ALL, now)).toBe(
      "revert_at_before_run"
    )
    expect(scheduleProblem({ run_at: null, revert_at: at(10) }, ALL, now)).toBeNull()
    const horizon = SCHEDULE_HORIZON_MS / MINUTE
    expect(scheduleProblem({ run_at: null, revert_at: at(horizon + 1) }, ALL, now)).toBe(
      "revert_at_too_far"
    )
  })

  it("refuses a time on a kind that runs only on approval, or a return it cannot make", () => {
    expect(
      scheduleProblem({ run_at: at(60), revert_at: null }, { run: false, revert: false }, now)
    ).toBe("schedule_not_supported")
    expect(
      scheduleProblem({ run_at: at(60), revert_at: at(120) }, { run: true, revert: false }, now)
    ).toBe("revert_not_supported")
  })

  it("gives the model a hint with each refusal, and the moments when they stand", () => {
    expect(plannedTimes({ run_at: "yarın" }, ZONE, ALL, now)).toMatchObject({
      error: "time_invalid",
      hint: expect.stringContaining("YYYY-MM-DDTHH:mm") as unknown,
    })
    expect(plannedTimes({ run_at: "2026-12-03T10:01" }, ZONE, ALL, now)).toMatchObject({
      error: "run_at_too_soon",
    })
    expect(plannedTimes({ run_at: "2026-12-04T09:00" }, ZONE, undefined, now)).toMatchObject({
      error: "schedule_not_supported",
    })
    expect(
      plannedTimes({ run_at: "2026-12-04T09:00", revert_at: "2026-12-05T09:00" }, ZONE, ALL, now)
    ).toEqual({
      run_at: new Date("2026-12-04T06:00:00Z"),
      revert_at: new Date("2026-12-05T06:00:00Z"),
    })
  })
})

describe("the time read aloud", () => {
  it("takes the locative its last number sounds for", () => {
    expect(locativeOf(9, 0)).toBe("da")
    expect(locativeOf(10, 0)).toBe("da")
    expect(locativeOf(12, 0)).toBe("de")
    expect(locativeOf(14, 0)).toBe("te")
    expect(locativeOf(15, 0)).toBe("te")
    expect(locativeOf(16, 0)).toBe("da")
    expect(locativeOf(20, 0)).toBe("de")
    expect(locativeOf(0, 0)).toBe("da")
    expect(locativeOf(13, 40)).toBe("ta")
    expect(locativeOf(10, 30)).toBe("da")
    expect(locativeOf(9, 1)).toBe("de")
    expect(locativeOf(9, 50)).toBe("de")
  })
})

describe("the card's line for its planned times, by state", () => {
  const run = new Date("2026-12-12T06:00:00Z")
  const revert = new Date("2026-12-15T06:00:00Z")
  const planned = { run_at: run, revert_at: revert, ran_at: null }
  const text = (fields: Partial<Parameters<typeof scheduleText>[0]>, locale: "tr" | "en" = "tr") =>
    scheduleText({ status: "scheduled", ...planned, ...fields }, ZONE, locale, now) ?? ""

  it("says when it will run and be put back while ahead", () => {
    for (const status of ["proposed", "scheduled", "confirmed"] as const) {
      const line = text({ status })
      expect(line).toMatch(
        /12 Aralık 09:00'da uygulanacak · .*15 Aralık 09:00'da eski haline dönecek$/
      )
    }
    expect(text({}, "en")).toMatch(
      /^Runs on .*12 December 09:00 · Put back on .*15 December 09:00$/
    )
  })

  it("speaks in the past once it ran, at the moment it ran, and once put back", () => {
    const ran = new Date("2026-12-12T06:01:00Z")
    expect(text({ status: "done", ran_at: ran })).toMatch(
      /12 Aralık 09:01'de uygulandı · .*eski haline dönecek$/
    )
    expect(text({ status: "undone", ran_at: ran })).toMatch(/eski haline döndü$/)
  })

  it("says it was not made, never approved or cancelled, without the return", () => {
    expect(text({ status: "failed" })).toMatch(/12 Aralık 09:00 için planlanmıştı; uygulanamadı$/)
    expect(text({ status: "expired" })).toMatch(/için önerilmişti; onaylanmadı$/)
    expect(text({ status: "cancelled" })).toMatch(/için planlanmıştı; plan iptal edildi$/)
    for (const status of ["failed", "expired", "cancelled"] as const) {
      expect(text({ status })).not.toContain("dön")
    }
  })

  it("for a return alone, the change runs on approval", () => {
    expect(text({ status: "proposed", run_at: null })).toMatch(
      /^Onaylayınca hemen uygulanacak · .*eski haline dönecek$/
    )
    expect(text({ status: "done", run_at: null })).toMatch(/^Uygulandı · /)
    expect(text({ status: "failed", run_at: null })).toBe("Uygulanamadı")
  })

  it("names the year only when it is not this one; nothing planned is no line", () => {
    expect(text({ run_at: new Date("2027-01-05T06:00:00Z"), revert_at: null })).toContain("2027")
    expect(text({})).not.toContain("2026")
    expect(
      scheduleText({ status: "done", run_at: null, revert_at: null, ran_at: null }, ZONE, "tr", now)
    ).toBeNull()
  })

  it("puts every state in a phase", () => {
    expect(phaseOf("scheduled")).toBe("ahead")
    expect(phaseOf("undoing")).toBe("ran")
    expect(phaseOf("failed")).toBe("failed")
  })
})

describe("a card's words once its change ran", () => {
  it("turns the summary and the row states to the past", () => {
    expect(pastSummary("5 ürünün fiyatı değişecek.", "tr")).toBe("5 ürünün fiyatı değişti.")
    expect(pastSummary("“Yaz” taslak olarak oluşturulacak.", "tr")).toBe(
      "“Yaz” taslak olarak oluşturuldu."
    )
    expect(pastSummary("5 products will change.", "en")).toBe("5 products changed.")
    expect(
      pastRows([{ state: "Değişecek" }, { state: "Atlanacak" }, { state: "x" }], "tr")
    ).toEqual([{ state: "Değişti" }, { state: "Atlandı" }, { state: "x" }])
  })

  it("keeps the words ahead before it ran, past after", () => {
    const rows = [{ state: "Değişecek" }]
    expect(tensed("scheduled", "tr", "2 ürün değişecek.", rows).summary).toBe("2 ürün değişecek.")
    expect(tensed("undone", "tr", "2 ürün değişecek.", rows)).toEqual({
      summary: "2 ürün değişti.",
      rows: [{ state: "Değişti" }],
    })
  })
})

describe("a planned card", () => {
  const rowOf = (fields: Partial<ActionRow>): ActionRow => ({
    id: "aiact_1",
    user_id: "user_1",
    conversation_id: "aichat_1",
    message_id: "aimsg_1",
    kind: "products.update_prices",
    locale: "tr",
    payload: {},
    preview: {
      summary: "2 ürünün fiyatı değişecek.",
      fields: [],
      table: null,
      counts: { targets: 2, changed: 2, unchanged: 0, skipped: 0 },
      warnings: [],
      body: null,
      reversible: true,
      screen: "products",
      target: null,
      zone: ZONE,
    },
    status: "scheduled",
    result: null,
    error_code: null,
    expires_at: at(10),
    undo_until: null,
    run_at: at(60),
    revert_at: at(24 * 60),
    ran_at: null,
    reminded_at: null,
    approved_at: now,
    created_at: now,
    updated_at: now,
    ...fields,
  })

  it("carries its times and their line, and offers to run now while planned", () => {
    const card = actionBlockOf(rowOf({}), [], now)

    expect(card.status).toBe("scheduled")
    expect(card.schedule).toEqual({
      run_at: at(60).toISOString(),
      revert_at: at(24 * 60).toISOString(),
      text: expect.stringContaining("uygulanacak") as unknown,
    })
    expect(card.can_run_now).toBe(true)
    expect(card.can_cancel_revert).toBe(false)
    expect(card.undo_until).toBeNull()
  })

  it("once run with its return ahead: the return may be taken off, the words are past", () => {
    const card = actionBlockOf(
      rowOf({ status: "done", ran_at: now, result: { undo: { written: [] } } }),
      [],
      now
    )

    expect(card.summary).toBe("2 ürünün fiyatı değişti.")
    expect(card.can_run_now).toBe(false)
    expect(card.can_cancel_revert).toBe(true)
    expect(card.schedule?.text).toContain("uygulandı")
  })

  it("has no planned line and no new button when nothing is planned", () => {
    const card = actionBlockOf(
      rowOf({ status: "proposed", run_at: null, revert_at: null }),
      [],
      now
    )

    expect(card.schedule).toBeNull()
    expect(card.can_run_now).toBe(false)
    expect(card.can_cancel_revert).toBe(false)
  })
})
