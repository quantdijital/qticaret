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

function Form() {
  const turnstile = useStaffTurnstile("staff_login")
  return (
    <div className="relative">
      <button type="button" onClick={turnstile.warm}>
        start
      </button>
      {turnstile.slot}
    </div>
  )
}

function renderForm() {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ turnstile: { site_key: "1x00000000000000000000AA" } }), {
          status: 200,
        })
      )
    )
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <Form />
    </QueryClientProvider>
  )
}

describe("useStaffTurnstile's slot", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    delete window.turnstile
  })

  it("keeps the widget's room: the form's width while hidden, its full height once shown", async () => {
    const drawn = fakeTurnstile()
    renderForm()
    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalled()
    })

    await userEvent.click(screen.getByRole("button", { name: "start" }))
    await waitFor(() => {
      expect(drawn).toHaveLength(1)
    })
    const box = screen.getByRole("group", { name: "Güvenlik doğrulaması" })
    const slot = box.closest<HTMLElement>("[data-turnstile]")

    // Hidden: out of the flow, but as wide as the box it sits in, so the widget measures a real width
    expect(slot).toHaveClass("absolute", "inset-x-0", "h-0", "overflow-hidden")
    expect(slot).not.toHaveClass("size-0")
    expect(slot).not.toHaveAttribute("data-interactive")

    // Shown: in the flow, the widget's whole height held, centred and never wider than the form
    act(() => {
      ;(drawn[0]?.["before-interactive-callback"] as () => void)()
    })
    expect(slot).toHaveAttribute("data-interactive")
    expect(slot).not.toHaveClass("absolute")
    expect(slot).toHaveClass("w-full", "items-center")
    expect(box).toHaveClass("min-h-[65px]", "w-full", "[&_iframe]:max-w-full", "[&_iframe]:mx-auto")
    expect(screen.getByRole("status")).toHaveTextContent("doğrulamayı tamamlayın")

    // Done: back out of the flow, the same container (the widget is not drawn again)
    act(() => {
      ;(drawn[0]?.["after-interactive-callback"] as () => void)()
    })
    expect(screen.getByRole("group", { name: "Güvenlik doğrulaması" })).toBe(box)
    expect(slot).toHaveClass("absolute", "h-0")
    expect(drawn).toHaveLength(1)
  })
})
