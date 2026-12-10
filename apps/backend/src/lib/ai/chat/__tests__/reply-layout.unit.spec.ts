import { TurnData } from "../datasets"
import { asServerNotes, historyOf } from "../history"
import { chatReplyOf, pointsBelow, withoutBlockPointers } from "../reply"
import { chatSystem } from "../system"

/** adr/0093 Ek 2026-12-03 (evaluation): the blocks are drawn below the words. */
describe("a reply that points at its blocks", () => {
  it("turns above into below for the words that point at a block", () => {
    expect(pointsBelow("Yukarıdaki tabloda en çok satanlar var; yukarıda da grafik.")).toBe(
      "Aşağıdaki tabloda en çok satanlar var; aşağıda da grafik."
    )
    expect(pointsBelow("See the chart above and the above table.")).toBe(
      "See the chart below and the table below."
    )
    // Not a pointer: left as written
    expect(pointsBelow("Orders above 1,000 TL rose.")).toBe("Orders above 1,000 TL rose.")
    expect(pointsBelow("Yukarıdakiler")).toBe("Yukarıdakiler")
  })

  it("is applied only when the reply shows a block", () => {
    const empty = new TurnData()
    expect(chatReplyOf("Yukarıdaki tabloya bakın.", empty, [], "tr").blocks[0]).toEqual({
      type: "text",
      text: "Yukarıdaki tabloya bakın.",
    })
    const shown = new TurnData()
    shown.blocks.push({
      type: "table",
      title: "Satış",
      columns: [{ key: "a", label: "A", format: "text" }],
      rows: [{ a: "x" }],
    } as never)
    const reply = chatReplyOf("Yukarıdaki tabloya bakın.", shown, [], "tr")
    expect(reply.blocks[0]).toEqual({ type: "text", text: "Aşağıdaki tabloya bakın." })
    expect(reply.context.text).toContain("Aşağıdaki")
  })

  it("tells the model where the blocks are drawn", () => {
    const system = chatSystem("tr", "2026-12-03")
    expect(system).toContain("BELOW the text")
    expect(system).toContain("aşağıdaki")
  })
})

describe("the notes of what was shown", () => {
  it("reach the model as the server's notes, not as its own words", () => {
    const line = "[shown table of top_products: title, units, sales; 10 rows]"
    expect(asServerNotes(`En çok satanlar.\n${line}`)).toBe(
      "En çok satanlar.\n(Server note: a table of top_products was shown under this answer.)"
    )
    const history = historyOf([
      { role: "user", model_context: { text: "En çok satanlar?" } },
      { role: "assistant", model_context: { text: `Liste aşağıda.\n${line}` } },
    ])
    expect(history[1]?.content).not.toContain("[shown")
  })

  it("are taken out of a reply that writes one back", () => {
    const reply = chatReplyOf(
      "Stoğu azalan 13 ürün var.\n[shown table of stock_items: product; 13 rows]\n(Server note: a table of x was shown under this answer.)",
      new TurnData(),
      [],
      "tr"
    )
    expect(reply.blocks).toEqual([{ type: "text", text: "Stoğu azalan 13 ürün var." }])
  })

  it("are taken out when wrapped in backticks or tags, once the line is cleaned", () => {
    const reply = chatReplyOf(
      "Stoğu azalan 13 ürün var.\n`[shown table of stock_items: product; 13 rows]`\n<i>(Server note: a table of x was shown under this answer.)</i>",
      new TurnData(),
      [],
      "tr"
    )
    expect(reply.blocks).toEqual([{ type: "text", text: "Stoğu azalan 13 ürün var." }])
    expect(reply.context.text).not.toContain("[shown")
  })
})

describe("words that promise a block not shown", () => {
  it("drop a sentence pointing at a table when none was shown", () => {
    expect(
      withoutBlockPointers("2 sipariş iptal edildi. Aşamalarına aşağıdaki tablodan bakabilirsiniz.")
    ).toBe("2 sipariş iptal edildi.")
    const reply = chatReplyOf(
      "2 sipariş iptal edildi.\n\nDetaylar aşağıdaki tabloda.",
      new TurnData(),
      [],
      "tr"
    )
    expect(reply.blocks).toEqual([{ type: "text", text: "2 sipariş iptal edildi." }])
  })

  it("answer the fixed sentence, not an empty bubble, when every sentence pointed at one", () => {
    const reply = chatReplyOf("Detaylar aşağıdaki tabloda.", new TurnData(), [], "tr")
    expect(reply.problems).toEqual(["empty"])
    expect(reply.blocks).toEqual([
      { type: "text", text: "Yanıt veremedim. Sorunuzu başka sözcüklerle yazmayı deneyin." },
    ])
  })

  it("take out a tool call written as text instead of refusing the answer", () => {
    const raw =
      "En yüksek satışı 59.430 TL ile Alaca Kılıcı yaptı.\n\n[[data:d1|top_products]]\n[[default_api:show_table{columns:[title,units,sales],data_ref:d1,limit:10,title:En Çok Satanlar}]]"
    const reply = chatReplyOf(raw, new TurnData(), [], "tr")
    expect(reply.problems).toEqual([])
    expect(reply.blocks).toEqual([
      { type: "text", text: "En yüksek satışı 59.430 TL ile Alaca Kılıcı yaptı." },
    ])
  })
})
