import type { MarketplaceAdapter } from "../../../lib/marketplaces/adapter"
import type { RemoteQuestion } from "../../../lib/marketplaces/questions"
import type { RemoteSettlement } from "../../../lib/marketplaces/settlements"
import { rowsOf } from "../../../lib/marketplaces/trendyol/rows"
import {
  remoteQuestionOfTrendyol,
  trendyolQuestionSchema,
} from "../../../lib/marketplaces/trendyol/qna"
import { settleStuckAnswers } from "../questions-pending"
import { pollQuestions } from "../questions-sync"
import { syncSettlements } from "../settlements-sync"

/**
 * The PR #653 security review: an answer left `sending` settled by reading
 * its question (O1); a row of an unknown shape skipped and counted, the
 * cursor kept at the last whole window when a read stops part way (O2).
 */

const AT = 10_000_000_000
const DAY = 24 * 60 * 60 * 1000

const raw = jest.fn<Promise<{ rows: unknown[] }>, [string, unknown[]]>(() =>
  Promise.resolve({ rows: [] })
)
const settleAnswer = jest.fn(() => Promise.resolve(true))
const upsertQuestion = jest.fn(() =>
  Promise.resolve({
    id: "mpq_1",
    inserted: false,
    status: "answered",
    answer_state: null,
    answer_attempted_at: null,
    reject_reason: null,
  })
)
jest.mock("../questions-store", () => ({
  knexOf: () => ({ raw: (sql: string, values: unknown[]) => raw(sql, values) }),
  settleAnswer: (...args: unknown[]) => settleAnswer(...(args as [])),
  upsertQuestion: (...args: unknown[]) => upsertQuestion(...(args as [])),
}))
const noteSync = jest.fn<Promise<void>, unknown[]>(() => Promise.resolve())
jest.mock("../core", () => ({
  noteCallFailed: jest.fn(),
  noteCallWorked: jest.fn(),
  noteSync: (...args: unknown[]) => noteSync(...args),
}))
const reportIssues = jest.fn<Promise<void>, unknown[]>(() => Promise.resolve())
jest.mock("../issues", () => ({
  CHANNEL_NAMES: { trendyol: "Trendyol" },
  reportIssues: (...args: unknown[]) => reportIssues(...args),
}))
const service = {
  listMarketplaceSyncRuns: jest.fn(() =>
    Promise.resolve([{ last_success_at: new Date(AT - 40 * DAY) }])
  ),
  resolveIssues: jest.fn(() => Promise.resolve()),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))
const container = { resolve: () => ({ createNotifications: jest.fn() }) } as never

const question = (status: RemoteQuestion["status"]): RemoteQuestion => ({
  remoteId: "77",
  text: "Soru",
  askedAt: new Date(AT - DAY),
  status,
  remoteStatus: status.toUpperCase(),
  productMainId: null,
  productName: null,
  webUrl: null,
  userName: null,
  public: true,
  answerText: null,
  answeredAt: null,
  rejectReason: null,
})

const stuck = (minutesAgo: number) => ({
  id: "mpq_1",
  remote_id: "77",
  answer_attempted_at: new Date(AT - minutesAgo * 60_000),
})

beforeEach(() => {
  jest.clearAllMocks()
  raw.mockResolvedValue({ rows: [] })
})

describe("an answer left sending (O1)", () => {
  it("is sent when the marketplace holds it, failed when the question still waits", async () => {
    raw.mockResolvedValueOnce({ rows: [stuck(20)] })
    const held = { fetchQuestion: jest.fn(() => Promise.resolve(question("pending_approval"))) }
    await settleStuckAnswers(container, "trendyol", held, new Date(AT))
    expect(settleAnswer).toHaveBeenLastCalledWith(container, "mpq_1", "sending", "sent", null)

    raw.mockResolvedValueOnce({ rows: [stuck(20)] })
    const waiting = { fetchQuestion: jest.fn(() => Promise.resolve(question("waiting"))) }
    await settleStuckAnswers(container, "trendyol", waiting, new Date(AT))
    expect(settleAnswer).toHaveBeenLastCalledWith(
      container,
      "mpq_1",
      "sending",
      "failed",
      "outcome_unknown"
    )
  })

  it("without a read by id, or a read failing past the give-up time, is failed: check there", async () => {
    raw.mockResolvedValueOnce({ rows: [stuck(20)] })
    await settleStuckAnswers(container, "trendyol", {}, new Date(AT))
    expect(settleAnswer).toHaveBeenCalledWith(
      container,
      "mpq_1",
      "sending",
      "failed",
      "outcome_unknown"
    )

    settleAnswer.mockClear()
    const broken = { fetchQuestion: jest.fn(() => Promise.reject(new Error("down"))) }
    raw.mockResolvedValueOnce({ rows: [stuck(20)] })
    await settleStuckAnswers(container, "trendyol", broken, new Date(AT))
    expect(settleAnswer).not.toHaveBeenCalled()
    raw.mockResolvedValueOnce({ rows: [stuck(120)] })
    await settleStuckAnswers(container, "trendyol", broken, new Date(AT))
    expect(settleAnswer).toHaveBeenCalledWith(
      container,
      "mpq_1",
      "sending",
      "failed",
      "outcome_unknown"
    )
  })
})

describe("rows of an unknown shape and a read stopped part way (O2)", () => {
  it("skips a bad row and counts it, keeping the good ones", () => {
    const good = { id: 1, text: "Soru", creationDate: AT, status: "WAITING_FOR_ANSWER" }
    const { rows, skipped } = rowsOf(trendyolQuestionSchema, [good, { id: 2 }, "x"])
    expect(skipped).toBe(2)
    expect(rows.map(remoteQuestionOfTrendyol).map((each) => each.remoteId)).toEqual(["1"])
  })

  it("reports skipped questions once and keeps the cursor at the last change read", async () => {
    let calls = 0
    const adapter = {
      fetchQuestions: jest.fn(() => {
        calls += 1
        if (calls === 2) {
          return Promise.reject(new Error("down"))
        }
        return Promise.resolve({
          items: [{ ...question("waiting"), changedAt: new Date(AT - 5 * DAY) }],
          pages: 2,
          skipped: 3,
        })
      }),
    } as unknown as MarketplaceAdapter
    await expect(pollQuestions(container, "trendyol", adapter, new Date(AT))).rejects.toThrow(
      "down"
    )
    expect(reportIssues).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(reportIssues.mock.calls[0])).toContain("3 rows skipped")
    // One window (14 days back, the floor): its first page read, up to its last change
    expect(noteSync).toHaveBeenCalledWith(
      container,
      "trendyol",
      "questions",
      { ok: true },
      new Date(AT - 5 * DAY)
    )
  })

  it("stores the whole settlement windows before a failing one and keeps the cursor there", async () => {
    const row = { remoteId: "s1" } as RemoteSettlement
    let calls = 0
    const adapter = {
      fetchSettlements: jest.fn(() => {
        calls += 1
        if (calls === 2) {
          return Promise.reject(new Error("ceiling"))
        }
        return Promise.resolve({ rows: [row], skipped: 1 })
      }),
    } as unknown as MarketplaceAdapter
    await expect(syncSettlements(container, "trendyol", adapter, new Date(AT))).rejects.toThrow(
      "ceiling"
    )
    const inserts = raw.mock.calls.filter(([sql]) =>
      sql.includes("INSERT INTO marketplace_settlement")
    )
    expect(inserts).toHaveLength(1)
    expect(reportIssues).toHaveBeenCalledTimes(1)
    const [, , kind, outcome, at] = noteSync.mock.calls[0] ?? []
    expect([kind, outcome]).toEqual(["settlements", { ok: true }])
    expect((at as Date).getTime()).toBeLessThan(AT)
  })
})
