import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { messageOf } from "../api/read"
import type { ChartBlock } from "../api/types"
import { BlockView } from "../components/chat-message"
import { csvName, csvRows, formatCell } from "./format"
import { textParts } from "./text-parts"

const navigate = vi.hoisted(() => vi.fn(() => Promise.resolve()))
const downloadCsv = vi.hoisted(() => vi.fn())

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }))
vi.mock("@/lib/csv", () => ({ downloadCsv }))

const nbsp = (text: string) => text.split(String.fromCharCode(160)).join(" ")

describe("a reply's text", () => {
  it("reads paragraphs, bullet lines and bold, and nothing else", () => {
    expect(textParts("İlk **kalın** satır\nikinci\n\n- bir\n- **iki**\n\nSon")).toEqual([
      {
        kind: "paragraph",
        lines: [
          [
            { text: "İlk ", bold: false },
            { text: "kalın", bold: true },
            { text: " satır", bold: false },
          ],
          [{ text: "ikinci", bold: false }],
        ],
      },
      {
        kind: "list",
        items: [[{ text: "bir", bold: false }], [{ text: "iki", bold: true }]],
      },
      { kind: "paragraph", lines: [[{ text: "Son", bold: false }]] },
    ])
  })

  it("draws markup and addresses as the characters they are", () => {
    const { container } = render(
      <BlockView
        block={{
          type: "text",
          text: '<img src=x onerror="alert(1)"> [bağlantı](https://ornek.com) **önemli**\n- madde',
        }}
      />
    )
    expect(container.querySelector("img")).toBeNull()
    expect(container.querySelector("a")).toBeNull()
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument()
    expect(screen.getByText("önemli").tagName).toBe("STRONG")
    expect(screen.getByRole("listitem")).toHaveTextContent("madde")
  })
})

describe("a reply's table", () => {
  const block = {
    type: "table" as const,
    title: "En çok satanlar",
    currency: "TRY",
    columns: [
      { key: "name", label: "Ürün", format: "text" as const },
      { key: "sales", label: "Satış", format: "money" as const },
      { key: "units", label: "Adet", format: "number" as const },
      { key: "share", label: "Pay", format: "percent" as const },
      { key: "day", label: "Tarih", format: "date" as const },
    ],
    rows: [{ name: "Çakı", sales: 1250.8, units: 12, share: 12.5, day: "2026-11-03" }],
  }

  beforeEach(() => {
    downloadCsv.mockClear()
  })

  it("formats each cell as its column says, numbers to the right", () => {
    render(<BlockView block={block} />)
    const table = screen.getByRole("table", { name: "En çok satanlar" })
    const cells = within(table)
      .getAllByRole("cell")
      .map((cell) => nbsp(cell.textContent))
    expect(cells).toEqual(["Çakı", "₺1.250,80", "12", "%12,5", "3 Kas 2026"])
    expect(within(table).getByRole("columnheader", { name: "Satış" })).toHaveClass("text-right")
    expect(within(table).getByRole("columnheader", { name: "Ürün" })).not.toHaveClass("text-right")
  })

  it("wraps a name and keeps a number on one line, so a long name never runs past a phone's edge", () => {
    render(<BlockView block={block} />)
    const table = screen.getByRole("table", { name: "En çok satanlar" })
    const [name, sales] = within(table).getAllByRole("cell")
    expect(name).toHaveClass("whitespace-normal")
    expect(sales).not.toHaveClass("whitespace-normal")
  })

  it("saves its rows as a CSV in the browser, numbers kept as numbers", async () => {
    render(<BlockView block={block} />)
    await userEvent.click(screen.getByRole("button", { name: "CSV indir" }))
    expect(downloadCsv).toHaveBeenCalledWith("en-çok-satanlar.csv", [
      ["Ürün", "Satış", "Adet", "Pay", "Tarih"],
      ["Çakı", 1250.8, 12, 12.5, "2026-11-03"],
    ])
  })

  it("draws a column repeating another once, and a variant named as its product once in its row", async () => {
    const stock = {
      type: "table" as const,
      title: "Stoku azalanlar",
      columns: [
        { key: "product", label: "Ürün", format: "text" as const },
        { key: "variant", label: "Varyant", format: "text" as const },
        { key: "copy", label: "Ürün adı", format: "text" as const },
        { key: "sku", label: "SKU", format: "text" as const },
        { key: "left", label: "Stok", format: "number" as const },
        { key: "min", label: "Eşik", format: "number" as const },
      ],
      rows: [
        {
          product: "Şef Bıçağı",
          variant: "Şef Bıçağı",
          copy: "Şef Bıçağı",
          sku: "A1",
          left: 0,
          min: 5,
        },
        { product: "Santoku", variant: "18 cm", copy: "Santoku", sku: "A2", left: 1, min: 5 },
      ],
    }
    render(<BlockView block={stock} />)
    // Names with a number come as a ranked list; the grid is a tap away
    await userEvent.click(screen.getByRole("button", { name: "Tablo olarak" }))
    const table = screen.getByRole("table", { name: "Stoku azalanlar" })
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((head) => head.textContent)
    ).toEqual(["Ürün", "Varyant", "SKU", "Stok", "Eşik"])
    const cells = within(table)
      .getAllByRole("cell")
      .map((cell) => cell.textContent)
    expect(cells).toEqual(["Şef Bıçağı", "", "A1", "0", "5", "Santoku", "18 cm", "A2", "1", "5"])
    // The CSV keeps every column as the server sent it
    await userEvent.click(screen.getByRole("button", { name: "CSV indir" }))
    expect(downloadCsv).toHaveBeenLastCalledWith("stoku-azalanlar.csv", [
      ["Ürün", "Varyant", "Ürün adı", "SKU", "Stok", "Eşik"],
      ["Şef Bıçağı", "Şef Bıçağı", "Şef Bıçağı", "A1", 0, 5],
      ["Santoku", "18 cm", "Santoku", "A2", 1, 5],
    ])
  })

  it("shows an empty cell as a dash and money without a currency as a number", () => {
    expect(formatCell(null, "money", "TRY")).toBe("—")
    expect(formatCell(1250.5, "money")).toBe("1.250,5")
    expect(csvName("  ")).toBe("tablo.csv")
    expect(csvRows([{ key: "a", label: "A", format: "number" }], [{ a: "7" }])).toEqual([
      ["A"],
      [7],
    ])
  })
})

describe("a reply's chart", () => {
  const chart = (kind: ChartBlock["chart"]): ChartBlock => ({
    type: "chart",
    chart: kind,
    title: "Günlük satış",
    currency: "TRY",
    x: { key: "day", label: "Gün", format: "date" },
    series: [{ key: "sales", label: "Satış", format: "money" }],
    rows: [
      { day: "2026-11-01", sales: 100 },
      { day: "2026-11-02", sales: 250.5 },
    ],
  })

  it.each(["line", "bar", "pie"] as const)(
    "draws a %s chart under its title, named for assistive tech",
    (kind) => {
      render(<BlockView block={chart(kind)} />)
      expect(screen.getByRole("heading", { name: "Günlük satış" })).toBeInTheDocument()
      expect(screen.getByRole("img", { name: "Grafik: Günlük satış" })).toBeInTheDocument()
    }
  )

  it("opens the same rows as a table with 'Tabloyu göster'", async () => {
    render(<BlockView block={chart("line")} />)
    expect(screen.queryByRole("table")).toBeNull()
    const toggle = screen.getByRole("button", { name: "Tabloyu göster" })
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    await userEvent.click(toggle)
    const table = screen.getByRole("table", { name: "Günlük satış" })
    expect(
      within(table)
        .getAllByRole("cell")
        .map((cell) => nbsp(cell.textContent))
    ).toEqual(["1 Kas 2026", "₺100,00", "2 Kas 2026", "₺250,50"])
    expect(screen.getByRole("button", { name: "Tabloyu gizle" })).toHaveAttribute(
      "aria-expanded",
      "true"
    )
  })

  it("draws bars of named things as a ranked list, every name and value written out", () => {
    render(
      <BlockView
        block={{
          ...chart("bar"),
          title: "En çok satanlar",
          x: { key: "name", label: "Ürün", format: "text" },
          series: [{ key: "sold", label: "Adet", format: "number" }],
          rows: [
            { name: "Şef Bıçağı 21 cm Paslanmaz", sold: 184 },
            { name: "Bileme Taşı", sold: 1250 },
          ],
        }}
      />
    )
    const list = screen.getByRole("figure", { name: "Grafik: En çok satanlar" })
    expect(within(list).getByText("Şef Bıçağı 21 cm Paslanmaz")).toBeInTheDocument()
    expect(within(list).getByText("1.250")).toBeInTheDocument()
  })

  it("leaves out the share beside values that are already shares", () => {
    render(
      <BlockView
        block={{
          ...chart("pie"),
          x: { key: "way", label: "Yöntem", format: "text" },
          series: [{ key: "share", label: "Pay", format: "percent" }],
          rows: [
            { way: "Kredi kartı", share: 62.4 },
            { way: "Havale", share: 37.6 },
          ],
        }}
      />
    )
    const items = screen.getAllByRole("listitem").map((item) => nbsp(item.textContent))
    expect(items).toEqual(["Kredi kartı%62,4", "Havale%37,6"])
  })
})

describe("a reply's screens", () => {
  it("offers a chip for a screen of the panel's map and nothing for an unknown key", async () => {
    render(
      <BlockView
        block={{
          type: "screens",
          screens: [
            { key: "reports", label: "nav.reports" },
            { key: "nowhere", label: "x" },
          ],
        }}
      />
    )
    const chips = screen.getAllByRole("button")
    expect(chips).toHaveLength(1)
    await userEvent.click(screen.getByRole("button", { name: "Götür: Raporlar" }))
    expect(navigate).toHaveBeenCalledWith({ to: "/reports" })
  })
})

describe("a message read from the server", () => {
  it("drops a block of a kind the page does not know and a screen key that is no key", () => {
    const message = messageOf({
      id: "m1",
      role: "assistant",
      created_at: "2026-12-02T10:00:00Z",
      blocks: [
        { type: "text", text: "Merhaba" },
        { type: "video", url: "https://ornek.com" },
        { type: "chart", chart: "radar", title: "x", x: { key: "a" }, series: [{ key: "b" }] },
        { type: "screens", screens: [{ key: "javascript:alert(1)", label: "x" }] },
        { type: "table", title: "T", columns: [{ key: "a", label: "A", format: "odd" }], rows: [] },
      ],
    })
    expect(message?.blocks).toEqual([
      { type: "text", text: "Merhaba" },
      { type: "table", title: "T", columns: [{ key: "a", label: "A", format: "text" }], rows: [] },
    ])
  })
})
