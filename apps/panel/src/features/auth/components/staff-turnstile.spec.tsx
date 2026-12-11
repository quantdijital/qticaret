import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { useStaffTurnstile } from "./staff-turnstile"

/** Cloudflare's widget, faked: keeps the options it was drawn with. */
function fakeTurnstile() {
  const drawn: Record<string, unknown>[] = []
  window.turnstile = {
    render: vi.fn((_el: HTMLElement, options: Record<string, unknown>) => {
      drawn.push(options)
      return "w1"
    }),
    execute: vi.fn(),
    reset: vi.fn(),
    remove: vi.fn(),
  }
  return drawn
}

function Form({ reserve }: { reserve?: boolean }) {
  const turnstile = useStaffTurnstile("staff_login", reserve === undefined ? {} : { reserve })
  return (
    <div className="relative">
      <button type="button" onClick={turnstile.warm}>
        start
      </button>
      {turnstile.slot}
    </div>
  )
}

function renderForm({
  siteKey = "1x00000000000000000000AA",
  reserve,
}: { siteKey?: string | null; reserve?: boolean } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ turnstile: { site_key: siteKey } }), { status: 200 })
      )
    )
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <Form {...(reserve === undefined ? {} : { reserve })} />
    </QueryClientProvider>
  )
}

const box = () => screen.getByRole("group", { name: "Güvenlik doğrulaması" })
const slotOf = (element: HTMLElement) => element.closest<HTMLElement>("[data-turnstile]")

const interact = (drawn: Record<string, unknown>[], name: string) => {
  act(() => {
    ;(drawn[0]?.[name] as () => void)()
  })
}

describe("useStaffTurnstile's slot", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    delete window.turnstile
  })

  it("holds the widget's room, full width, from the first paint: nothing moves when it shows or goes", async () => {
    const drawn = fakeTurnstile()
    renderForm()
    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalled()
    })

    // Before any touch, before the script: the room is there already
    const room = box()
    const slot = slotOf(room)
    expect(slot).not.toHaveClass("absolute")
    expect(slot).toHaveClass("w-full")
    expect(room).toHaveClass("min-h-[65px]", "w-full", "[&_iframe]:max-w-full")
    const before = slot?.className

    // Drawn with the page, untouched, and always shown: the room is never empty
    await waitFor(() => {
      expect(drawn).toHaveLength(1)
    })
    expect(drawn[0]).toMatchObject({ appearance: "always", execution: "execute" })
    expect(window.turnstile?.execute).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole("button", { name: "start" }))
    expect(drawn).toHaveLength(1)
    interact(drawn, "before-interactive-callback")
    expect(slot).toHaveAttribute("data-interactive")
    expect(slot?.className).toBe(before)
    expect(screen.getByRole("status")).toHaveTextContent("doğrulamayı tamamlayın")

    interact(drawn, "after-interactive-callback")
    expect(box()).toBe(room)
    expect(slot?.className).toBe(before)
    expect(drawn).toHaveLength(1)
  })

  it("takes no room when the shop does not use Turnstile", async () => {
    renderForm({ siteKey: null })
    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalled()
    })
    await waitFor(() => {
      expect(screen.queryByRole("group", { name: "Güvenlik doğrulaması" })).toBeNull()
    })
  })

  it("draws a second widget out of the flow at the form's width, in it only while it wants a click", async () => {
    const drawn = fakeTurnstile()
    renderForm({ reserve: false })
    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalled()
    })
    expect(screen.queryByRole("group", { name: "Güvenlik doğrulaması" })).toBeNull()

    await userEvent.click(screen.getByRole("button", { name: "start" }))
    await waitFor(() => {
      expect(drawn).toHaveLength(1)
    })
    expect(drawn[0]).toMatchObject({ appearance: "interaction-only" })
    const slot = slotOf(box())
    expect(slot).toHaveClass("absolute", "inset-x-0", "h-0", "overflow-hidden")
    expect(slot).not.toHaveClass("size-0")

    interact(drawn, "before-interactive-callback")
    expect(slot).not.toHaveClass("absolute")
    expect(box()).toHaveClass("min-h-[65px]", "w-full")
  })
})
