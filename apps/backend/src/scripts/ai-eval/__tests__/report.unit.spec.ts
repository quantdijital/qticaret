import { AI_EVAL_QUESTIONS, blockLine, evalReport } from "../report"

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

  it("escapes a table cell's pipe", () => {
    expect(blockLine({ type: "table", title: "a|b", columns: [], rows: [] })).toContain("a\\|b")
  })
})
