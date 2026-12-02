import type { PanelScreen } from "../../assistant/screens"
import { CHAT_CAPS, conversationTitle } from "../blocks"
import { TurnData, aliasOf, datasetOf, datasetView, fitViews } from "../datasets"
import type { Dataset } from "../datasets"
import { historyOf } from "../history"
import { buildChart, buildTable } from "../present"
import { chatReplyOf, chatText } from "../reply"

/** adr/0093 §3–§7: the pure parts of the chat page: datasets, blocks, the reply, the history. */

const days = (count: number): Dataset =>
  datasetOf(
    "tr",
    {
      name: "sales_over_time",
      about: "One row per day.",
      columns: [
        { key: "bucket", tr: "Gün", en: "Day", format: "date" },
        { key: "sales", tr: "Satış", en: "Sales", format: "money" },
        { key: "rate", tr: "Oran", en: "Rate", format: "percent" },
        { key: "title", tr: "Ad", en: "Name", format: "text" },
      ],
      currency: "TRY",
    },
    Array.from({ length: count }, (_, index) => ({
      bucket: `2026-01-${String((index % 28) + 1).padStart(2, "0")}`,
      sales: `${String(index + 1)}.50`,
      rate: 10,
      title: `Ürün ${String(index + 1)}`,
    }))
  )

describe("datasets", () => {
  it("reads a Medusa amount as a number and drops what does not fit the format", () => {
    const dataset = datasetOf(
      "en",
      {
        name: "x",
        about: "",
        columns: [
          { key: "sales", tr: "Satış", en: "Sales", format: "money" },
          { key: "name", tr: "Ad", en: "Name", format: "text" },
        ],
      },
      [{ sales: "1250.00", name: { nested: true } }, { sales: "abc", name: "  " }, null]
    )
    expect(dataset.columns[0]).toEqual({ key: "sales", label: "Sales", format: "money" })
    expect(dataset.rows).toEqual([
      { sales: 1250, name: null },
      { sales: null, name: null },
    ])
  })

  it("shows the model an alias in place of a masked column, never the name", () => {
    const alias = aliasOf("tr", "cus_01")
    expect(alias).toMatch(/^Müşteri [0-9A-F]{4}$/)
    expect(aliasOf("tr", "cus_01")).toBe(alias)
    const dataset: Dataset = {
      name: "top_customers",
      about: "",
      columns: [{ key: "customer", label: "Müşteri", format: "text" }],
      rows: [{ customer: "Ayşe Yılmaz" }, { customer: "Mehmet Demir" }],
      // A row without its alias is empty to the model, not its real value
      masked: { customer: [alias] },
    }
    const view = datasetView("d1", dataset, 30)
    expect(view.rows).toEqual([[alias], [null]])
    expect(JSON.stringify(view)).not.toMatch(/Ayşe|Mehmet/)
  })

  it("fits the views in the budget by showing fewer rows of each", () => {
    const entries = [
      ["d1", days(200)],
      ["d2", days(200)],
    ] as const
    const wide = fitViews(entries, 100_000)
    expect(wide[0]?.rows).toHaveLength(30)
    const narrow = fitViews(entries, 1_500)
    expect(JSON.stringify(narrow).length).toBeLessThanOrEqual(1_500)
    expect(narrow[0]?.row_count).toBe(200)
  })

  it("gives refs in order and stops at the turn's limit", () => {
    const turn = new TurnData()
    expect(turn.add(days(1))).toBe("d1")
    expect(turn.add(days(1))).toBe("d2")
    expect(turn.get("d2")?.name).toBe("sales_over_time")
    expect(turn.get("d9")).toBeUndefined()
  })
})

describe("blocks built from a dataset", () => {
  it("caps a table at 50 rows and 8 columns and names the currency", () => {
    const built = buildTable(days(80), { title: "  Günlük   satış  " })
    expect(built.ok).toBe(true)
    if (built.ok) {
      expect(built.block.title).toBe("Günlük satış")
      expect(built.block.rows).toHaveLength(CHAT_CAPS.tableRows)
      expect(built.block.currency).toBe("TRY")
      expect(built.block.columns.map((column) => column.key)).toEqual([
        "bucket",
        "sales",
        "rate",
        "title",
      ])
    }
  })

  it("answers an unknown column with the ones there are", () => {
    const built = buildTable(days(3), { title: "t", columns: ["sales", "profit"] })
    expect(built).toEqual({
      ok: false,
      error: "unknown_column",
      detail: { unknown: ["profit"], columns: ["bucket", "sales", "rate", "title"] },
    })
  })

  it("refuses a text column as a series", () => {
    const built = buildChart(
      days(3),
      { chart: "bar", title: "t", x: "bucket", series: ["title"] },
      "tr"
    )
    expect(built.ok).toBe(false)
    if (!built.ok) {
      expect(built.error).toBe("series_not_numeric")
      expect(built.detail).toEqual({ numeric_columns: ["sales", "rate"] })
    }
  })

  it("groups a long line into at most 100 points: amounts summed, percentages averaged", () => {
    const built = buildChart(
      days(250),
      { chart: "line", title: "t", x: "bucket", series: ["sales", "rate"] },
      "tr"
    )
    expect(built.ok).toBe(true)
    if (built.ok) {
      expect(built.block.rows.length).toBeLessThanOrEqual(CHAT_CAPS.chartPoints)
      // Three days a point: 1.5 + 2.5 + 3.5
      expect(built.block.rows[0]).toEqual({ bucket: "2026-01-01", sales: 7.5, rate: 10 })
      expect(built.note).toEqual({ points: 84, grouped_rows_per_point: 3 })
    }
  })

  it("keeps a pie to 8 slices, the rest under Diğer", () => {
    const built = buildChart(
      days(20),
      { chart: "pie", title: "t", x: "title", series: ["sales"] },
      "tr"
    )
    expect(built.ok).toBe(true)
    if (built.ok) {
      expect(built.block.rows).toHaveLength(CHAT_CAPS.pieSlices)
      expect(built.block.rows[0]).toEqual({ title: "Ürün 20", sales: 20.5 })
      // 1.5 + … + 13.5
      expect(built.block.rows[7]).toEqual({ title: "Diğer", sales: 97.5 })
    }
    const two = buildChart(
      days(5),
      { chart: "pie", title: "t", x: "title", series: ["sales", "rate"] },
      "tr"
    )
    expect(two.ok).toBe(false)
  })
})

describe("the reply", () => {
  const screens = [
    { key: "reports.sales", label: "nav.reports.sales" },
    { key: "settings.shipping", label: "nav.shipping" },
  ] as unknown as PanelScreen[]

  it("keeps paragraphs, lists and bold; takes out markup, tables' rules, addresses and contacts", () => {
    const text = chatText(
      [
        "## Özet",
        "",
        "",
        "Satış **1.250,00 TL** oldu.Geçen haftaya göre arttı!!!",
        "* birinci <b>madde</b>",
        "- ikinci `madde`",
        "| Ürün | Adet |",
        "|---|---|",
        "| Kalem | 3 |",
        "```",
        "Ayrıntı: https://example.com/rapor ve www.example.com",
        "Yazın: ali@example.com ya da 0532 123 45 67",
      ].join("\n"),
      6_000
    )
    expect(text).toBe(
      [
        "Özet",
        "",
        "Satış **1.250,00 TL** oldu. Geçen haftaya göre arttı!",
        "- birinci madde",
        "- ikinci madde",
        "Ürün · Adet",
        "Kalem · 3",
        "Ayrıntı: ve",
        "Yazın: … ya da …",
      ].join("\n")
    )
  })

  it("cuts a long answer at a line's end", () => {
    const text = chatText(Array.from({ length: 50 }, () => "Bir satır metin.").join("\n"), 200)
    expect(Array.from(text).length).toBeLessThanOrEqual(201)
    expect(text.endsWith("…")).toBe(true)
  })

  it("turns a screen's marker into a link, only for a screen the person sees", () => {
    const reply = chatReplyOf(
      "Satış raporuna aşağıdaki düğmeden gidebilirsiniz.\n[[reports.sales]] [[settings.api]]",
      new TurnData(),
      screens,
      "tr"
    )
    expect(reply.blocks).toEqual([
      { type: "text", text: "Satış raporuna aşağıdaki düğmeden gidebilirsiniz." },
      { type: "screens", screens: [{ key: "reports.sales", label: "nav.reports.sales" }] },
    ])
    expect(reply.problems).toEqual([])
  })

  it("puts the names back for the person and keeps the aliases for the model", () => {
    const turn = new TurnData()
    const alias = aliasOf("tr", "cus_01")
    turn.aliases.set(alias, "Ayşe Yılmaz")
    turn.shown.push("[shown table of top_customers: customer, spent; 1 rows]")
    turn.blocks.push({ type: "table", title: "t", columns: [], rows: [] })
    const reply = chatReplyOf(`En çok harcayan **${alias}** oldu.`, turn, screens, "tr")
    expect(reply.blocks[0]).toEqual({ type: "text", text: "En çok harcayan **Ayşe Yılmaz** oldu." })
    expect(reply.blocks[1]?.type).toBe("table")
    expect(reply.context.text).toBe(
      `En çok harcayan **${alias}** oldu.\n[shown table of top_customers: customer, spent; 1 rows]`
    )
    expect(reply.context.text).not.toContain("Ayşe")
  })

  it("replaces a reply the gate turns down and shows none of its blocks", () => {
    const turn = new TurnData()
    turn.blocks.push({ type: "table", title: "t", columns: [], rows: [] })
    const reply = chatReplyOf(`Bakın: <img src=x onerror=alert(1)`, turn, screens, "tr")
    expect(reply.problems).toContain("markup")
    expect(reply.blocks).toEqual([
      { type: "text", text: "Yanıt veremedim. Sorunuzu başka sözcüklerle yazmayı deneyin." },
    ])
    expect(chatReplyOf("", new TurnData(), screens, "en").problems).toEqual(["empty"])
  })
})

describe("the history and the title", () => {
  it("reads back model_context only, the last messages within the budget, from one of the person's", () => {
    const kept = [
      { role: "user", model_context: { text: "ilk soru" } },
      { role: "assistant", model_context: { text: "ilk cevap" } },
      { role: "user", model_context: null },
      { role: "assistant", model_context: { text: "yetim cevap" } },
      { role: "user", model_context: { text: "son soru" } },
      { role: "assistant", model_context: { text: "son cevap", blocks: ["never read"] } },
    ]
    expect(historyOf(kept)).toEqual([
      { role: "user", content: "ilk soru" },
      { role: "assistant", content: "ilk cevap" },
      { role: "assistant", content: "yetim cevap" },
      { role: "user", content: "son soru" },
      { role: "assistant", content: "son cevap" },
    ])
    expect(historyOf(kept, { messages: 24, chars: 30 })).toEqual([
      { role: "user", content: "son soru" },
      { role: "assistant", content: "son cevap" },
    ])
    expect(historyOf(kept, { messages: 1, chars: 1_000 })).toEqual([])
  })

  it("titles a conversation from its first 60 characters", () => {
    expect(conversationTitle("  Bu hafta\n ne sattım?  ")).toBe("Bu hafta ne sattım?")
    const long = conversationTitle("a".repeat(80))
    expect(Array.from(long)).toHaveLength(61)
    expect(long.endsWith("…")).toBe(true)
  })
})
