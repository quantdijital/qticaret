import { TurnData } from "../datasets"
import type { Row } from "../blocks"
import { showChartTool } from "../tools/show"
import type { ChatToolContext } from "../tools/types"

/** A chart of fewer than two points is refused, so the model says it in words (evaluation 2026-12-03). */

function contextWith(rows: Row[]): { context: ChatToolContext; ref: string } {
  const turn = new TurnData()
  const ref = turn.add({
    name: "payment_methods",
    about: "",
    columns: [
      { key: "method", label: "Yöntem", format: "text" },
      { key: "sales", label: "Satış", format: "money" },
    ],
    rows,
  })
  return { context: { turn, locale: "tr" } as ChatToolContext, ref: ref ?? "" }
}

const pie = (ref: string) => ({
  data_ref: ref,
  chart: "pie" as const,
  title: "Ödeme yöntemleri",
  x: "method",
  series: ["sales"],
})

describe("show_chart with too few points", () => {
  it("refuses a pie with one slice and shows nothing", async () => {
    const { context, ref } = contextWith([{ method: "system", sales: 217147 }])
    const result = await showChartTool.run(context, pie(ref))
    expect(result.model).toMatchObject({ error: "too_few_points", points: 1 })
    expect(context.turn.blocks).toEqual([])
    expect(context.turn.shown).toEqual([])
  })

  it("counts only the slices a pie draws: a zero slice does not make two", async () => {
    const { context, ref } = contextWith([
      { method: "system", sales: 100 },
      { method: "card", sales: 0 },
    ])
    const result = await showChartTool.run(context, pie(ref))
    expect(result.model).toMatchObject({ error: "too_few_points" })
  })

  it("refuses a one-bar chart too", async () => {
    const { context, ref } = contextWith([{ method: "system", sales: 100 }])
    const result = await showChartTool.run(context, { ...pie(ref), chart: "bar" })
    expect(result.model).toMatchObject({ error: "too_few_points" })
  })

  it("draws two slices", async () => {
    const { context, ref } = contextWith([
      { method: "system", sales: 100 },
      { method: "card", sales: 50 },
    ])
    const result = await showChartTool.run(context, pie(ref))
    expect(result.model).toMatchObject({ shown: "chart", points: 2 })
    expect(context.turn.blocks).toHaveLength(1)
  })
})
