import { act, render, renderHook, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { usePhoneList } from "../hooks/use-phone-list"
import { DataTable } from "./data-table"
import type { Column } from "./data-table"

interface Row {
  id: string
  name: string
  city: string
  total: string
  state: string
  day: string
}

const rows: Row[] = [
  {
    id: "a",
    name: "Ayşe Yılmaz",
    city: "İstanbul",
    total: "₺1.240",
    state: "Hazırlanacak",
    day: "Bugün",
  },
  { id: "b", name: "Mehmet Kaya", city: "Ankara", total: "₺860", state: "Kargoda", day: "Bugün" },
  { id: "c", name: "Can Demir", city: "İzmir", total: "₺499", state: "Teslim edildi", day: "Dün" },
]

const columns: Column<Row>[] = [
  {
    key: "pick",
    header: "Seç",
    cell: () => <input type="checkbox" aria-label="seç" />,
    mobile: false,
  },
  { key: "name", header: "Müşteri", cell: (row) => row.name, fill: true },
  { key: "city", header: "Şehir", cell: (row) => row.city },
  { key: "state", header: "Durum", cell: (row) => row.state, mobile: "status" },
  { key: "total", header: "Tutar", cell: (row) => row.total, align: "right" },
]

function phone(on: boolean) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: on && query.startsWith("(max-width"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList
  )
}

beforeEach(() => {
  phone(true)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("DataTable on a phone", () => {
  it("draws rows from the columns: name, the line under it, the amount and state at the end", async () => {
    const open = vi.fn()
    render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        onRowClick={open}
        mobileGroup={(row) => row.day}
        empty="Boş"
      />
    )
    expect(screen.queryByRole("table")).toBeNull()
    // No checkboxes: picking several is a long press, later
    expect(screen.queryByRole("checkbox")).toBeNull()
    const items = screen.getAllByRole("listitem")
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent("Ayşe Yılmaz")
    expect(items[0]).toHaveTextContent("İstanbul")
    expect(items[0]).toHaveTextContent("₺1.240")
    expect(items[0]).toHaveTextContent("Hazırlanacak")
    // Two days, each under its heading
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Bugün",
      "Dün",
    ])
    await userEvent.click(screen.getByText("Can Demir"))
    expect(open).toHaveBeenCalledWith(rows[2])
  })

  it("leaves out a column the table hides on a phone, so a fact drawn in the name cell shows once", () => {
    const stock: Column<Row>[] = [
      {
        key: "name",
        header: "Ürün",
        fill: true,
        cell: (row) => (
          <span>
            {row.name} <span className="sm:hidden">{row.state}</span>
          </span>
        ),
      },
      {
        key: "state",
        header: "Durum",
        className: "hidden sm:table-cell",
        cell: (row) => row.state,
      },
      { key: "total", header: "Raf", align: "right", cell: (row) => row.total },
    ]
    render(<DataTable columns={stock} rows={rows} rowKey={(row) => row.id} empty="Boş" />)
    const first = screen.getAllByRole("listitem")[0]
    expect(first?.textContent.match(/Hazırlanacak/g)).toHaveLength(1)
    expect(first).toHaveTextContent("₺1.240")
  })

  it("holds its skeleton rows back for 200 ms, so a quick answer never flashes them", () => {
    vi.useFakeTimers()
    const { container } = render(
      <DataTable columns={columns} rows={undefined} rowKey={(row) => row.id} loading empty="Boş" />
    )
    expect(container.querySelector("[data-slot=skeleton]")).toBeNull()
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(container.querySelector("[data-slot=skeleton]")).not.toBeNull()
  })

  it("offers the next page under the rows", async () => {
    const onLoadMore = vi.fn()
    render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        empty="Boş"
        more={{ hasMore: true, loading: false, onLoadMore }}
      />
    )
    await userEvent.click(screen.getByRole("button", { name: /loadMore|Daha fazla yükle/ }))
    expect(onLoadMore).toHaveBeenCalled()
  })

  it("stays a table wider", () => {
    phone(false)
    render(<DataTable columns={columns} rows={rows} rowKey={(row) => row.id} empty="Boş" />)
    expect(screen.getByRole("table")).toBeInTheDocument()
  })
})

describe("usePhoneList", () => {
  const page = (n: number) => [{ id: `r${String(n)}` }]

  it("keeps each page's rows and adds the next under them, a new search starting again", () => {
    const onPage = vi.fn()
    const { result, rerender } = renderHook(
      (props: { rows: { id: string }[] | undefined; page: number; stale: boolean; key: string }) =>
        usePhoneList({
          rows: props.rows,
          page: props.page,
          pageSize: 1,
          count: 3,
          stale: props.stale,
          resetKey: props.key,
          rowKey: (row) => row.id,
          onPage,
        }),
      { initialProps: { rows: page(0), page: 0, stale: false, key: "a" } }
    )
    expect(result.current.rows).toEqual(page(0))
    result.current.more?.onLoadMore()
    expect(onPage).toHaveBeenCalledWith(1)
    // The previous page is kept while the next one loads
    rerender({ rows: page(0), page: 1, stale: true, key: "a" })
    expect(result.current.more?.loading).toBe(true)
    rerender({ rows: page(1), page: 1, stale: false, key: "a" })
    expect(result.current.rows).toEqual([...page(0), ...page(1)])
    expect(result.current.more?.hasMore).toBe(true)
    rerender({ rows: page(7), page: 0, stale: false, key: "b" })
    expect(result.current.rows).toEqual(page(7))
  })

  it("goes back to the first page when opened on a later one", () => {
    const onPage = vi.fn()
    renderHook(() =>
      usePhoneList({
        rows: page(2),
        page: 2,
        pageSize: 1,
        count: 3,
        stale: false,
        resetKey: "a",
        rowKey: (row) => row.id,
        onPage,
      })
    )
    expect(onPage).toHaveBeenCalledWith(0)
  })

  it("starts again from the first page when a kept page comes back changed", () => {
    const onPage = vi.fn()
    const { result, rerender } = renderHook(
      (props: { rows: { id: string }[]; page: number }) =>
        usePhoneList({
          rows: props.rows,
          page: props.page,
          pageSize: 1,
          count: 3,
          stale: false,
          resetKey: "a",
          rowKey: (row) => row.id,
          onPage,
        }),
      { initialProps: { rows: page(0), page: 0 } }
    )
    rerender({ rows: page(1), page: 1 })
    expect(result.current.rows).toEqual([...page(0), ...page(1)])
    // Pulled to refresh: the shown page's records came again, changed
    rerender({ rows: page(5), page: 1 })
    expect(onPage).toHaveBeenCalledWith(0)
    rerender({ rows: page(4), page: 0 })
    expect(result.current.rows).toEqual(page(4))
  })

  it("leaves a wide screen's paging alone", () => {
    phone(false)
    const { result } = renderHook(() =>
      usePhoneList({
        rows: page(0),
        page: 0,
        pageSize: 1,
        count: 3,
        stale: false,
        resetKey: "a",
        rowKey: (row) => row.id,
        onPage: () => undefined,
      })
    )
    expect(result.current.more).toBeUndefined()
  })
})
