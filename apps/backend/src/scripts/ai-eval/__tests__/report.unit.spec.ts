import {
  AI_EVAL_QUESTIONS,
  EVAL_REPORT_NOTICE,
  blockLine,
  evalAllowed,
  evalOutPath,
  evalReport,
} from "../report"

describe("the AI chat's quality report (adr/0085 Ek 2026-12-03)", () => {
  it("asks the same eight Turkish questions on every path", () => {
    expect(AI_EVAL_QUESTIONS).toHaveLength(8)
    expect(new Set(AI_EVAL_QUESTIONS).size).toBe(8)
  })

  it("writes each answer by its shape, failures as they came", () => {
    const report = evalReport({
      service: "gemini",
      model: "gemini-4-hydrogen",
      startedAt: "2026-12-03T10:00:00.000Z",
      answers: [
        {
          question: "Bu ay kaç sipariş?",
          ms: 4200,
          error: null,
          blocks: [
            { type: "text", text: "Bu ay 12 sipariş.\nCiro 4.500 TL." },
            { type: "table", title: "Ürünler", columns: [{ label: "Ürün" }], rows: [["A"], ["B"]] },
            { type: "chart", chart: "bar", title: "Kategori", rows: [1, 2, 3] },
          ],
        },
        { question: "Stok?", ms: 600, error: '{"key":"ai.rate_limited"}', blocks: [] },
      ],
    })
    expect(report).toContain("# Yapay zekâ sohbet değerlendirmesi: gemini")
    expect(report).toContain("model `gemini-4-hydrogen`")
    expect(report).toContain("Cevaplanan: 1 / 2 · ortalama 2.4 sn")
    expect(report).toContain("- metin: Bu ay 12 sipariş. ⏎ Ciro 4.500 TL.")
    expect(report).toContain('- tablo "Ürünler": Ürün · 2 satır')
    expect(report).toContain('- grafik (bar) "Kategori" · 3 nokta')
    expect(report).toContain('- HATA: {"key":"ai.rate_limited"}')
  })

  it("runs on a local shop only and writes into the git-ignored folder, with the data warning", () => {
    expect(evalAllowed("development")).toBe(true)
    expect(evalAllowed("test")).toBe(true)
    expect(evalAllowed("production")).toBe(false)
    expect(evalAllowed("staging")).toBe(false)
    expect(evalAllowed(undefined)).toBe(false)
    expect(evalOutPath("qwen", undefined)).toBe(".ai-eval/ai-eval-qwen.md")
    expect(evalOutPath("qwen", "/tmp/x.md")).toBe("/tmp/x.md")
    const report = evalReport({ service: "qwen", model: null, startedAt: "x", answers: [] })
    expect(report).toContain(EVAL_REPORT_NOTICE)
  })

  it("escapes a table cell's pipe", () => {
    expect(blockLine({ type: "table", title: "a|b", columns: [], rows: [] })).toContain("a\\|b")
  })
})
