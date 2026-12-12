import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { MobileTopBar } from "../patterns/mobile-top-bar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"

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

afterEach(() => {
  vi.unstubAllGlobals()
})

function DatePopover() {
  return (
    <Popover>
      <PopoverTrigger>Tarih aralığı</PopoverTrigger>
      <PopoverContent>Başlangıç</PopoverContent>
    </Popover>
  )
}

/**
 * What opens from a control is a sheet from the bottom on a phone
 * (`theme/mobile.css` places what is marked; the owner, 2026-12-12: the
 * dropdowns slid off the screen and over the top bar).
 */
describe("Pickers on a phone", () => {
  it("marks a popover as a sheet on a phone, and makes it modal", async () => {
    phone(true)
    const user = userEvent.setup()
    render(
      <>
        <DatePopover />
        <button type="button">Altında</button>
      </>
    )
    await user.click(screen.getByRole("button", { name: "Tarih aralığı" }))
    const content = screen.getByText("Başlangıç")
    expect(content).toHaveAttribute("data-phone-sheet")
    // Modal: the page under the scrim is out of reach
    expect(
      screen.getByRole("button", { name: "Altında", hidden: true }).closest("[aria-hidden=true]")
    ).not.toBeNull()
  })

  it("keeps a popover by its control on a wide screen", async () => {
    phone(false)
    const user = userEvent.setup()
    render(<DatePopover />)
    await user.click(screen.getByRole("button", { name: "Tarih aralığı" }))
    expect(screen.getByText("Başlangıç")).not.toHaveAttribute("data-phone-sheet")
  })

  it("marks a menu as a sheet on a phone", async () => {
    phone(true)
    const user = userEvent.setup()
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>İşlemler</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Yazdır</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
    await user.click(screen.getByRole("button", { name: "İşlemler" }))
    expect(await screen.findByRole("menu")).toHaveAttribute("data-phone-sheet")
  })
})

/** The owner, 2026-12-12: "başlıklar butonların üstüne giriyor" as the page scrolled. */
describe("MobileTopBar", () => {
  it("gives the title its own column between the sides, never laid over them", () => {
    phone(true)
    const { container } = render(<MobileTopBar />)
    const row = container.querySelector("[data-slot=mobile-top-bar-row]")
    expect(row?.className).toContain(
      "grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)]"
    )
    // Three cells; none is placed absolutely over another
    expect(row?.children).toHaveLength(3)
    expect(row?.innerHTML).not.toContain("absolute")
  })
})
