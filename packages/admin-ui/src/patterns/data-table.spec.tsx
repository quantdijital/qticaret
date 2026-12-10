import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { toast } from "sonner"
import { describe, expect, it, vi } from "vitest"
import { DataTable } from "./data-table"
import type { Column } from "./data-table"
import { ResultLine, useResult } from "./result-line"

vi.mock("sonner", () => ({ toast: { success: vi.fn() } }))

interface Charge {
  id: string
  period: string
  amount: string
}

const ROWS: Charge[] = [
  { id: "chg_ara", period: "Aralık 2026", amount: "1.490,00 ₺" },
  { id: "chg_kas", period: "Kasım 2026", amount: "1.490,00 ₺" },
  { id: "chg_eki", period: "Ekim 2026", amount: "990,00 ₺" },
]

const COLUMNS: Column<Charge>[] = [
  { key: "period", header: "Dönem", cell: (row) => row.period },
  { key: "amount", header: "Tutar", align: "right", cell: (row) => row.amount },
]

function Charges({ first = null }: { first?: string | null }) {
  const [open, setOpen] = useState<string | null>(first)
  return (
    <>
      <input aria-label="Ara" placeholder="Mağaza adı" />
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(row) => row.id}
        empty="Kayıt yok"
        expansion={{
          open,
          onOpenChange: setOpen,
          rowLabel: (row) => row.period,
          render: (row) => <p>{`${row.period} ayrıntısı`}</p>,
        }}
      />
    </>
  )
}

describe("DataTable", () => {
  it("draws as before without rows that open: no toggle column, no detail row", () => {
    const { container } = render(
      <DataTable columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} empty="Kayıt yok" />
    )
    expect(screen.getAllByRole("columnheader")).toHaveLength(2)
    expect(screen.queryByRole("button")).toBeNull()
    expect(container.querySelector("[data-row-key]")).toBeNull()
  })

  it("opens a row in place under itself, one at a time, with its toggle saying so", async () => {
    render(<Charges />)

    const toggle = screen.getByRole("button", { name: "Aralık 2026 ayrıntısını aç" })
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    await userEvent.click(toggle)
    const open = screen.getByRole("button", { name: "Aralık 2026 ayrıntısını kapat" })
    expect(open).toHaveAttribute("aria-expanded", "true")
    const detail = document.getElementById(open.getAttribute("aria-controls") ?? "")
    expect(detail && within(detail).getByText("Aralık 2026 ayrıntısı")).toBeTruthy()

    // A click on another row closes the first
    await userEvent.click(screen.getByText("Kasım 2026"))
    expect(screen.queryByText("Aralık 2026 ayrıntısı")).toBeNull()
    expect(screen.getByText("Kasım 2026 ayrıntısı")).toBeInTheDocument()
  })

  it("moves with j and k, never while typing", async () => {
    render(<Charges first="chg_ara" />)

    screen.getByRole("button", { name: "Aralık 2026 ayrıntısını kapat" }).focus()
    await userEvent.keyboard("j")
    expect(screen.getByText("Kasım 2026 ayrıntısı")).toBeInTheDocument()
    await userEvent.keyboard("k")
    expect(screen.getByText("Aralık 2026 ayrıntısı")).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText("Ara"), "jk")
    expect(screen.getByText("Aralık 2026 ayrıntısı")).toBeInTheDocument()
  })
})

describe("ResultLine", () => {
  it("says what changed with an undo that does not time out, and clears once undone", async () => {
    const undo = vi.fn(() => Promise.resolve())
    function Part() {
      const done = useResult()
      return (
        <>
          <button
            type="button"
            onClick={() => {
              done.show({ text: "Paket Profesyonel oldu", undo })
            }}
          >
            Kaydet
          </button>
          <ResultLine
            result={done.result}
            undoing={done.undoing}
            onUndo={done.undo}
            onClear={done.clear}
          />
        </>
      )
    }
    render(<Part />)

    await userEvent.click(screen.getByRole("button", { name: "Kaydet" }))
    expect(screen.getByRole("status")).toHaveTextContent("Paket Profesyonel oldu")
    const [text, options] = vi.mocked(toast.success).mock.calls[0] ?? []
    expect(text).toBe("Paket Profesyonel oldu")
    expect(options?.action).toMatchObject({ label: "Geri al" })
    await act(async () => {
      await userEvent.click(screen.getByRole("button", { name: "Geri al" }))
    })
    expect(undo).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("")
    })
  })
})
