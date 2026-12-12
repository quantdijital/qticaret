import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { ChartBlock, TableBlock } from "../../api/types"
import { BlockView } from "../../components/chat-message"
import { kpisOf, rankedOf, tilesOf } from "./shape"

vi.mock("@/lib/csv", () => ({ downloadCsv: vi.fn() }))
// The chart itself is the shared wrapper's; these tests read the tiles above it
vi.mock("@qticaret/admin-ui/charts/line-chart", () => ({ LineChart: () => null }))
vi.mock("@qticaret/admin-ui/charts/sparkline", () => ({
  Sparkline: ({ values }: { values: number[] }) => <span data-points={values.join(",")} />,
}))

const nbsp = (text: string | null) => (text ?? "").replace(/\u00a0/g, " ")

const sales: ChartBlock = {
  type: "chart",
  chart: "line",
  title: "Son 3 gün",
  currency: "TRY",
  x: { key: "bucket", label: "Gün", format: "date" },
  series: [
    { key: "sales", label: "Satış", format: "money" },
    { key: "previous_sales", label: "Önceki satış", format: "money" },
  ],
  rows: [
    { bucket: "2026-12-01", sales: 100, previous_sales: 50 },
    { bucket: "2026-12-02", sales: 200, previous_sales: 100 },
    { bucket: "2026-12-03", sales: 300, previous_sales: 150 },
  ],
}

const top: TableBlock = {
  type: "table",
  title: "En çok satanlar",
  currency: "TRY",
  columns: [
    { key: "title", label: "Ürün", format: "text" },
    { key: "units", label: "Adet", format: "number" },
    { key: "sales", label: "Satış", format: "money" },
  ],
  rows: [
    { title: "Şef Bıçağı", units: 23, sales: 56350 },
    { title: "Santoku", units: 17, sales: 28175 },
  ],
}

describe("rich shapes read from the blocks", () => {
  it("totals a line over time and its change against the period before", () => {
    const [kpi, ...rest] = kpisOf(sales)
    expect(rest).toEqual([])
    expect(kpi).toMatchObject({ value: 600, change: 100, points: [100, 200, 300] })
  })

  it("ranks named things by their money, the other numbers kept", () => {
    expect(rankedOf(top)).toMatchObject({
      name: { key: "title" },
      value: { key: "sales" },
      others: [{ key: "units" }],
      state: null,
    })
    // Dates first, or a single row: not a ranking
    expect(rankedOf({ ...top, rows: top.rows.slice(0, 1) })).toBeNull()
  })

  it("draws a single row of numbers as tiles", () => {
    const one: TableBlock = {
      type: "table",
      title: "Bu ay",
      columns: [
        { key: "orders", label: "Sipariş", format: "number" },
        { key: "sales", label: "Satış", format: "money" },
      ],
      rows: [{ orders: 12, sales: 4500 }],
    }
    expect(tilesOf(one)?.map((column) => column.key)).toEqual(["orders", "sales"])
    expect(tilesOf(top)).toBeNull()
  })
})

describe("rich renderers in a reply", () => {
  it("leads a sales line with its total, change and sparkline", () => {
    render(<BlockView block={sales} />)
    const strip = document.querySelector("[data-slot=kpi-strip]")
    expect(strip).not.toBeNull()
    expect(nbsp(strip?.textContent ?? "")).toContain("₺600,00")
    expect(nbsp(strip?.textContent ?? "")).toContain("+%100")
    expect(strip?.querySelector("[data-points]")).toHaveAttribute("data-points", "100,200,300")
  })

  it("lists the top products ranked with bars, and opens them as a table on request", async () => {
    render(<BlockView block={top} />)
    const list = screen.getByRole("list", { name: "En çok satanlar" })
    const rows = within(list).getAllByRole("listitem")
    expect(nbsp(rows[0]?.textContent ?? "")).toContain("Şef Bıçağı")
    expect(nbsp(rows[0]?.textContent ?? "")).toContain("₺56.350,00")
    expect(nbsp(rows[1]?.textContent ?? "")).toContain("Adet 17")
    await userEvent.click(screen.getByRole("button", { name: "Tablo olarak" }))
    expect(screen.getByRole("table", { name: "En çok satanlar" })).toBeInTheDocument()
  })
})
