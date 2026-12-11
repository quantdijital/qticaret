import { act, fireEvent, render, screen } from "@testing-library/react"
import { useRef, useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PeekHoldProvider, useHoldPeek, usePeek } from "./use-peek"

/** A menu inside the peeking sidebar whose content opens elsewhere (a portal). */
function Menu() {
  const [open, setOpen] = useState(false)
  useHoldPeek(open)
  return (
    <button
      type="button"
      onClick={() => {
        setOpen(!open)
      }}
    >
      {open ? "menu open" : "menu closed"}
    </button>
  )
}

function Sidebar({ onPeek }: { onPeek: (open: boolean) => void }) {
  const box = useRef<HTMLDivElement | null>(null)
  const peek = usePeek(onPeek, box)
  return (
    <div data-testid="sidebar" ref={box} onMouseEnter={peek.enter} onMouseLeave={peek.leave}>
      <PeekHoldProvider value={peek.hold}>
        <Menu />
      </PeekHoldProvider>
    </div>
  )
}

/** The pointer leaving the sidebar for somewhere outside it (a menu's portal, the page). */
function leave(sidebar: HTMLElement) {
  fireEvent.mouseLeave(sidebar)
  fireEvent.mouseOver(document.body)
}

describe("the auto menu held open by its own menus", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("opens on resting and folds a moment after the pointer leaves", () => {
    const onPeek = vi.fn()
    render(<Sidebar onPeek={onPeek} />)
    fireEvent.mouseEnter(screen.getByTestId("sidebar"))
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(onPeek).toHaveBeenLastCalledWith(true)
    leave(screen.getByTestId("sidebar"))
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(onPeek).toHaveBeenLastCalledWith(false)
  })

  it("stays open while the account menu is open, the pointer gone into it", () => {
    const onPeek = vi.fn()
    render(<Sidebar onPeek={onPeek} />)
    const sidebar = screen.getByTestId("sidebar")
    fireEvent.mouseEnter(sidebar)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    fireEvent.click(screen.getByRole("button", { name: "menu closed" }))
    // The menu's content is outside the sidebar: the pointer leaves, comes back, leaves
    leave(sidebar)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    fireEvent.mouseEnter(sidebar)
    leave(sidebar)
    act(() => {
      vi.advanceTimersByTime(1000)
    })

    expect(onPeek).not.toHaveBeenCalledWith(false)
    expect(onPeek.mock.calls.every(([open]) => open === true)).toBe(true)
  })

  it("folds once when the menu closes with the pointer outside", () => {
    const onPeek = vi.fn()
    render(<Sidebar onPeek={onPeek} />)
    const sidebar = screen.getByTestId("sidebar")
    fireEvent.mouseEnter(sidebar)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    fireEvent.click(screen.getByRole("button", { name: "menu closed" }))
    leave(sidebar)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    onPeek.mockClear()

    // Closed from outside (a menu item chosen, Escape): the pointer stays out
    fireEvent.click(screen.getByRole("button", { name: "menu open" }))
    fireEvent.mouseOver(document.body)
    act(() => {
      vi.advanceTimersByTime(1000)
    })

    expect(onPeek.mock.calls).toEqual([[false]])
  })

  it("stays open when the menu closes with the pointer back on the sidebar", () => {
    const onPeek = vi.fn()
    render(<Sidebar onPeek={onPeek} />)
    const sidebar = screen.getByTestId("sidebar")
    fireEvent.mouseEnter(sidebar)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    fireEvent.click(screen.getByRole("button", { name: "menu closed" }))
    leave(sidebar)
    fireEvent.mouseEnter(sidebar)
    onPeek.mockClear()

    fireEvent.click(screen.getByRole("button", { name: "menu open" }))
    act(() => {
      vi.advanceTimersByTime(1000)
    })

    expect(onPeek).not.toHaveBeenCalledWith(false)
  })
})
