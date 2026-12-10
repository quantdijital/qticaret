import type { PanelScreen } from "../../assistant/screens"
import type { Block } from "../blocks"
import { TurnData, aliasOf } from "../datasets"
import { customerRefsOf, withCustomerNames } from "../names"
import { chatReplyOf, titleProblems } from "../reply"
import { showChartTool, showTableTool } from "../tools/show"
import type { ChatToolContext } from "../tools/types"

/** adr/0093 §4, §7 (security review 2026-12-03): no name in a kept reply, the title gated. */

const screens: PanelScreen[] = []

describe("customers' names", () => {
  it("keeps a reply under aliases, with the customer each stands for beside it", () => {
    const turn = new TurnData()
    const alias = turn.aliasFor("tr", "cus_01")
    turn.aliasFor("tr", "cus_02")
    turn.shown.push("[shown table of top_customers: customer, spent; 1 rows]")
    turn.blocks.push({
      type: "table",
      title: "t",
      columns: [{ key: "customer", label: "Müşteri", format: "text" }],
      rows: [{ customer: alias }],
    })
    const reply = chatReplyOf(`En çok harcayan **${alias}** oldu.`, turn, screens, "tr")
    expect(reply.blocks[0]).toEqual({ type: "text", text: `En çok harcayan **${alias}** oldu.` })
    // Only the aliases the blocks name are kept
    expect(reply.context.customers).toEqual({ [alias]: "cus_01" })
    expect(reply.context.text).toContain(alias)
  })

  it("puts the names in when answered: the name now, a deleted customer said so, a stranger left", () => {
    const blocks: Block[] = [
      { type: "text", text: "Müşteri 3FA9 ve Müşteri 00AB, ayrıca Müşteri FFFF ve Customer 1234." },
      {
        type: "table",
        title: "Müşteri 3FA9 siparişleri",
        columns: [{ key: "customer", label: "Müşteri", format: "text" }],
        rows: [{ customer: "Müşteri 3FA9" }, { customer: "Müşteri 00AB" }, { customer: "Başka" }],
      },
    ]
    const refs = { "Müşteri 3FA9": "cus_1", "Müşteri 00AB": "cus_gone", "Customer 1234": "cus_x" }
    const named = withCustomerNames(blocks, refs, new Map([["cus_1", "Ayşe Yılmaz"]]))
    expect(named[0]).toEqual({
      type: "text",
      text: "Ayşe Yılmaz ve Silinmiş müşteri, ayrıca Müşteri FFFF ve Deleted customer.",
    })
    expect(named[1]).toMatchObject({
      title: "Ayşe Yılmaz siparişleri",
      rows: [{ customer: "Ayşe Yılmaz" }, { customer: "Silinmiş müşteri" }, { customer: "Başka" }],
    })
    // A customer with no name of any kind keeps the alias
    expect(withCustomerNames(blocks, refs, new Map([["cus_1", null]]))[0]).toMatchObject({
      text: expect.stringContaining("Müşteri 3FA9 ve") as string,
    })
    // Kept as they were
    expect(JSON.stringify(blocks)).not.toContain("Ayşe")
  })

  it("reads the refs a kept message holds and nothing else", () => {
    expect(customerRefsOf({ text: "x", customers: { "Müşteri 3FA9": "cus_1", bad: 3 } })).toEqual({
      "Müşteri 3FA9": "cus_1",
    })
    expect(customerRefsOf({ text: "x" })).toEqual({})
    expect(customerRefsOf({ customers: ["cus_1"] })).toEqual({})
    expect(customerRefsOf(null)).toEqual({})
  })

  it("never gives two customers of a turn the same alias", () => {
    const seen = new Map<string, string>()
    let pair: [string, string] | null = null
    for (let index = 0; pair === null && index < 20_000; index++) {
      const id = `cus_${String(index)}`
      const alias = aliasOf("tr", id)
      const other = seen.get(alias)
      if (other === undefined) {
        seen.set(alias, id)
      } else {
        pair = [other, id]
      }
    }
    expect(pair).not.toBeNull()
    const [first, second] = pair ?? ["", ""]
    const turn = new TurnData()
    const one = turn.aliasFor("tr", first)
    const two = turn.aliasFor("tr", second)
    expect(one).toMatch(/^Müşteri [0-9A-F]{4}$/)
    expect(two).toMatch(/^Müşteri [0-9A-F]{6,12}$/)
    expect(two).not.toBe(one)
    // The same customer again: the alias it already has
    expect(turn.aliasFor("tr", second)).toBe(two)
    expect(turn.customers.get(one)).toBe(first)
    expect(turn.customers.get(two)).toBe(second)
  })
})

describe("what the model writes", () => {
  it("turns down a reply with an unbroken run before cleaning it", () => {
    const reply = chatReplyOf(`Bakın ${"a.b".repeat(40)} burada`, new TurnData(), screens, "tr")
    expect(reply.problems).toEqual(["noise"])
    expect(reply.blocks).toHaveLength(1)
  })

  it("holds a title to the reply's gate", () => {
    expect(titleProblems("Günlük satış")).toEqual([])
    expect(titleProblems("En çok satan 10 ürün (son 30 gün)")).toEqual([])
    expect(titleProblems("Satış <b>raporu</b>")).not.toEqual([])
    expect(titleProblems("Ayrıntı: ornek.com adresinde")).not.toEqual([])
    expect(titleProblems("Bana yazın: ali@ornek.com")).not.toEqual([])
    expect(titleProblems("Arayın 0532 123 45 67")).not.toEqual([])
    expect(titleProblems("**Satış**")).not.toEqual([])
    expect(titleProblems("x".repeat(80))).toEqual(["noise"])
  })

  it("answers a bad title with invalid_title and shows nothing", async () => {
    const turn = new TurnData()
    const ref = turn.add({
      name: "sales_over_time",
      about: "",
      columns: [
        { key: "bucket", label: "Gün", format: "date" },
        { key: "sales", label: "Satış", format: "money" },
      ],
      rows: [{ bucket: "2026-12-01", sales: 10 }],
    })
    const context = { turn, locale: "tr" } as ChatToolContext
    const table = await showTableTool.run(context, {
      data_ref: ref ?? "",
      title: "Tıklayın: https://ornek.com",
    })
    const chart = await showChartTool.run(context, {
      data_ref: ref ?? "",
      chart: "line",
      title: "<script>",
      x: "bucket",
      series: ["sales"],
    })
    expect(table.model).toMatchObject({ error: "invalid_title" })
    expect(chart.model).toMatchObject({ error: "invalid_title" })
    expect(turn.blocks).toEqual([])
    const good = await showTableTool.run(context, { data_ref: ref ?? "", title: "Günlük satış" })
    expect(good.model).toMatchObject({ shown: "table" })
  })
})
