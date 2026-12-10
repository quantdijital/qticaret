import { AI_TASK_NAMES_TR, aiTaskNameTr } from "../../../lib/ai/task-names"
import { aiTasks } from "../../../lib/ai/registry/tasks"
import type { AiUsageReport } from "../../ai/usage-report"
import { aiUsageExport, aiUsageTables } from "../types/ai-usage-export"

const funding = { calls: 0, credits: 0, input_tokens: 0, output_tokens: 0 }

const REPORT: AiUsageReport = {
  period: "custom",
  from: "2026-11-01",
  to: "2026-11-02",
  totals: { calls: 7, succeeded: 5, refused: 1, failed: 1, credits: 12 },
  funding: { platform_credit: { ...funding, calls: 4, credits: 12 }, own_key: funding },
  tasks: [
    {
      id: "seo_title",
      calls: 4,
      succeeded: 3,
      refused: 1,
      failed: 0,
      credits: 12,
      own_key_calls: 0,
      input_tokens: 0,
      output_tokens: 0,
      images: 0,
    },
    {
      id: "brand_new_task",
      calls: 3,
      succeeded: 2,
      refused: 0,
      failed: 1,
      credits: 0,
      own_key_calls: 3,
      input_tokens: 100,
      output_tokens: 50,
      images: 0,
    },
  ],
  requesters: [
    { id: "user_1", kind: "staff", name: "Ayşe Yılmaz", calls: 4, credits: 12 },
    { id: "user_gone", kind: "staff", name: null, calls: 1, credits: 0 },
    { id: "storefront", kind: "storefront", name: null, calls: 1, credits: 0 },
    { id: null, kind: "system", name: null, calls: 1, credits: 0 },
  ],
  days: [
    { day: "2026-11-01", calls: 7, credits: 12 },
    { day: "2026-11-02", calls: 0, credits: 0 },
  ],
}

describe("ai_usage.export: the screen's numbers as a file", () => {
  it("writes a table per view, tasks named in Turkish, people as the screen names them", () => {
    const tables = aiUsageTables(REPORT)
    expect(tables.tasks).toEqual([
      ["İş", "Kullanım", "Başarılı", "Reddedilen", "Hatalı", "Kredi", "Token (kendi anahtar)"],
      ["Arama başlığı", 4, 3, 1, 0, 12, 0],
      // A task the table does not know yet is shown by its id
      ["brand_new_task", 3, 2, 0, 1, 0, 150],
    ])
    expect(tables.staff).toEqual([
      ["Kim", "Kullanım", "Kredi"],
      ["Ayşe Yılmaz", 4, 12],
      ["Ayrılmış çalışan", 1, 0],
      ["Vitrin araması", 1, 0],
      ["Sistem / toplu iş", 1, 0],
    ])
    expect(tables.days).toEqual([
      ["Gün", "Kullanım", "Kredi"],
      ["2026-11-01", 7, 12],
      ["2026-11-02", 0, 0],
    ])
  })

  it("never writes a cost column", () => {
    const headers = Object.values(aiUsageTables(REPORT)).map((rows) => rows[0])
    expect(JSON.stringify(headers)).not.toMatch(/maliyet|cost|TL|USD/i)
  })

  it("is the owner's and admin's, holds personal data, and takes the screen's periods only", () => {
    expect(aiUsageExport).toMatchObject({ managersOnly: true, containsPersonalData: true })
    expect(aiUsageExport.input.safeParse({ period: "this_month" }).success).toBe(true)
    expect(aiUsageExport.input.safeParse({ period: "custom" }).success).toBe(false)
    expect(
      aiUsageExport.input.safeParse({ period: "this_month", from: "2026-11-01" }).success
    ).toBe(false)
    expect(aiUsageExport.input.safeParse({ period: "this_month", table: "costs" }).success).toBe(
      false
    )
  })
})

describe("AI_TASK_NAMES_TR", () => {
  it("names every task of the registry", () => {
    const missing = aiTasks("test")
      .map((task) => task.id)
      .filter((id) => !(id in AI_TASK_NAMES_TR))
    expect(missing).toEqual([])
    expect(aiTaskNameTr("unknown_task")).toBe("unknown_task")
  })
})
