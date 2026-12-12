import { act, fireEvent, render, renderHook, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { setSelectMode, useSelectableList, useSelectMode } from "../hooks/use-select-mode"
import { DataTable } from "./data-table"
import type { Column } from "./data-table"

interface Row {
  id: string
  name: string
}

const rows: Row[] = [
  { id: "a", name: "Ayşe Yılmaz" },
  { id: "b", name: "Mehmet Kaya" },
]
const columns: Column<Row>[] = [{ key: "name", header: "Ad", cell: (row) => row.name, fill: true }]

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query.startsWith("(max-width"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList
  )
})
afterEach(() => {
  act(() => {
    setSelectMode(false)
  })
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const surface = (name: string) => {
  const node = screen.getByText(name).closest("[data-slot=mobile-row] > div:last-child")
  if (!node) {
    throw new Error(`no row ${name}`)
  }
  return node
}

function List({
  selected,
  onChange,
  onOpen = () => undefined,
  run = () => undefined,
}: {
  selected: Set<string>
  onChange: (next: Set<string>) => void
  onOpen?: (row: Row) => void
  run?: (row: Row) => void
}) {
  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      onRowClick={onOpen}
      empty="Boş"
      selection={{ selected, onChange, rowLabel: (row) => row.name }}
      swipe={(row) => [
        {
          key: "ship",
          label: "Kargola",
          tone: "ink",
          onRun: () => {
            run(row)
          },
        },
      ]}
    />
  )
}

describe("a phone row's gestures", () => {
  it("starts picking with a half-second hold, then a tap picks instead of opening", () => {
    vi.useFakeTimers()
    const onChange = vi.fn()
    const onOpen = vi.fn()
    const { rerender } = render(<List selected={new Set()} onChange={onChange} onOpen={onOpen} />)
    expect(screen.queryByRole("checkbox")).toBeNull()

    fireEvent.pointerDown(surface("Ayşe Yılmaz"), { clientX: 10, clientY: 10 })
    act(() => {
      vi.advanceTimersByTime(499)
    })
    expect(onChange).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onChange).toHaveBeenLastCalledWith(new Set(["a"]))
    fireEvent.pointerUp(surface("Ayşe Yılmaz"))
    // The hold's own click is swallowed
    fireEvent.click(surface("Ayşe Yılmaz"))
    expect(onOpen).not.toHaveBeenCalled()

    rerender(<List selected={new Set(["a"])} onChange={onChange} onOpen={onOpen} />)
    fireEvent.click(surface("Mehmet Kaya"))
    expect(onChange).toHaveBeenLastCalledWith(new Set(["a", "b"]))
    expect(onOpen).not.toHaveBeenCalled()
    expect(screen.getAllByRole("listitem")[0]).toHaveAttribute("aria-selected", "true")
  })

  it("lets the rows go when picking ends", () => {
    const onChange = vi.fn()
    render(<List selected={new Set(["a"])} onChange={onChange} />)
    act(() => {
      setSelectMode(true)
    })
    act(() => {
      setSelectMode(false)
    })
    expect(onChange).toHaveBeenLastCalledWith(new Set())
  })

  it("does not start picking when the finger moves: a scroll is the page's", () => {
    vi.useFakeTimers()
    const onChange = vi.fn()
    render(<List selected={new Set()} onChange={onChange} />)
    fireEvent.pointerDown(surface("Ayşe Yılmaz"), { clientX: 10, clientY: 10 })
    fireEvent.pointerMove(surface("Ayşe Yılmaz"), { clientX: 11, clientY: 40 })
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(onChange).not.toHaveBeenCalled()
  })

  it("shows its actions dragged left, and runs one", () => {
    const run = vi.fn()
    const onOpen = vi.fn()
    render(<List selected={new Set()} onChange={() => undefined} onOpen={onOpen} run={run} />)
    const row = surface("Ayşe Yılmaz") as HTMLElement
    row.setPointerCapture = () => undefined
    fireEvent.pointerDown(row, { clientX: 300, clientY: 10 })
    fireEvent.pointerMove(row, { clientX: 260, clientY: 12 })
    fireEvent.pointerMove(row, { clientX: 220, clientY: 12 })
    fireEvent.pointerUp(row)
    fireEvent.click(row)
    expect(onOpen).not.toHaveBeenCalled()
    expect(row.style.transform).toBe("translateX(-76px)")
    fireEvent.click(screen.getByRole("button", { name: "Kargola" }))
    expect(run).toHaveBeenCalledWith(rows[0])
  })

  it("opens the record on a plain tap", () => {
    const onOpen = vi.fn()
    render(<List selected={new Set()} onChange={() => undefined} onOpen={onOpen} />)
    fireEvent.click(surface("Mehmet Kaya"))
    expect(onOpen).toHaveBeenCalledWith(rows[1])
  })
})

describe("picking on a phone", () => {
  it("is offered only while a list that can pick is on screen", () => {
    const mode = renderHook(() => useSelectMode())
    expect(mode.result.current.available).toBe(false)
    const list = renderHook(({ on }) => useSelectableList(on, () => undefined), {
      initialProps: { on: true },
    })
    expect(mode.result.current.available).toBe(true)
    list.unmount()
    expect(mode.result.current).toEqual({ available: false, active: false })
  })
})
