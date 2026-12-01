import { QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { clientWith } from "@/features/bulk-messages/bulk-messages.fixtures"
import { BrandSettings } from "./brand-settings"
import type { EmailDesignSettings } from "./brand"

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))

const URL = "/admin/platform-settings/email_design"

const STORED: EmailDesignSettings = {
  color: null,
  font: "arial",
  show_logo: true,
  footer_text: null,
  allow_html_block: false,
}

describe("BrandSettings (docs/27 M3)", () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation((url: string, init?: { method?: string; body?: unknown }) =>
      url === URL
        ? Promise.resolve({
            section: "email_design",
            values: init?.method === "POST" ? init.body : STORED,
            version: 2,
          })
        : Promise.reject(new Error(`unexpected ${url}`))
    )
  })

  it("stays folded and unread until opened", async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={clientWith()}>
        <BrandSettings />
      </QueryClientProvider>
    )
    const toggle = screen.getByRole("button", { name: /Marka ayarları/ })
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(fetchMock).not.toHaveBeenCalled()
    await user.click(toggle)
    expect(await screen.findByText("Üstte logoyu göster")).toBeInTheDocument()
  })

  it("saves its own colour and footer line, apart from the campaign", async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={clientWith()}>
        <BrandSettings />
      </QueryClientProvider>
    )
    await user.click(screen.getByRole("button", { name: /Marka ayarları/ }))
    const save = await screen.findByRole("button", { name: "Kaydet" })
    expect(save).toBeDisabled()

    await user.click(screen.getByRole("switch", { name: "Ayrı renk kullan" }))
    const color = screen.getByLabelText("Ana renk")
    await user.clear(color)
    await user.type(color, "#12")
    expect(save).toBeDisabled()
    await user.type(color, "ab56")
    await user.type(screen.getByLabelText("Alt bilgi satırı"), "  Hafta içi 9-18  ")
    await user.click(save)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        URL,
        expect.objectContaining({
          method: "POST",
          body: {
            color: "#12ab56",
            font: "arial",
            show_logo: true,
            footer_text: "Hafta içi 9-18",
            allow_html_block: false,
          },
        })
      )
    })
    // Saved and folded again
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Marka ayarları/ })).toHaveAttribute(
        "aria-expanded",
        "false"
      )
    })
  })

  it("keeps the stored values on Vazgeç", async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={clientWith()}>
        <BrandSettings />
      </QueryClientProvider>
    )
    await user.click(screen.getByRole("button", { name: /Marka ayarları/ }))
    await user.click(await screen.findByRole("button", { name: "Vazgeç" }))
    expect(
      (fetchMock.mock.calls as [string, { method?: string } | undefined][]).some(
        ([, init]) => init?.method === "POST"
      )
    ).toBe(false)
  })
})
